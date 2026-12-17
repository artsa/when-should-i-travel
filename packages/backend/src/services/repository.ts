import crypto from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  type CreateFavoriteRouteInput,
  DEFAULT_USER_PREFERENCES,
  type FavoriteRoute,
  type UserPreferences,
  UserPreferencesSchema,
} from '@when-should-i-travel/shared';
import { getBackendEnv } from '../config/env.js';

type InviteStatus = 'PENDING' | 'ACCEPTED' | 'DISABLED';

export interface InviteRecord {
  email: string;
  status: InviteStatus;
  invitedBy: string;
  invitedAt: string;
  cognitoSub?: string;
  disabledAt?: string;
  disabledReason?: string;
}

export interface AppRepository {
  getInvite(email: string): Promise<InviteRecord | null>;
  markInviteAccepted(email: string, cognitoSub: string): Promise<void>;
  isUserDisabled(email?: string): Promise<boolean>;
  getPreferences(userSub: string): Promise<UserPreferences>;
  savePreferences(userSub: string, prefs: UserPreferences): Promise<UserPreferences>;
  listFavorites(userSub: string): Promise<FavoriteRoute[]>;
  createFavorite(userSub: string, input: CreateFavoriteRouteInput): Promise<FavoriteRoute>;
  deleteFavorite(userSub: string, favoriteId: string): Promise<void>;
  incrementDailyQuota(userSub: string, action: 'PLAN' | 'GEO', limit: number): Promise<boolean>;
}

const MAX_FAVORITES_PER_USER = 25;

export class DynamoAppRepository implements AppRepository {
  private readonly doc: DynamoDBDocumentClient;
  private readonly tableName: string;

  constructor(tableName?: string, region?: string) {
    const env = getBackendEnv();
    this.tableName = tableName ?? env.TABLE_NAME;
    this.doc = DynamoDBDocumentClient.from(
      new DynamoDBClient({ region: region ?? env.AWS_REGION }),
    );
  }

  async getInvite(email: string): Promise<InviteRecord | null> {
    const normalized = email.trim().toLowerCase();
    const result = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `INVITE#${normalized}`, SK: 'META' },
      }),
    );
    if (!result.Item) return null;
    return {
      email: normalized,
      status: result.Item.status as InviteStatus,
      invitedBy: String(result.Item.invitedBy ?? 'admin'),
      invitedAt: String(result.Item.invitedAt ?? ''),
      cognitoSub: result.Item.cognitoSub ? String(result.Item.cognitoSub) : undefined,
      disabledAt: result.Item.disabledAt ? String(result.Item.disabledAt) : undefined,
      disabledReason: result.Item.disabledReason ? String(result.Item.disabledReason) : undefined,
    };
  }

  async markInviteAccepted(email: string, cognitoSub: string): Promise<void> {
    const normalized = email.trim().toLowerCase();
    await this.doc.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `INVITE#${normalized}`, SK: 'META' },
        UpdateExpression: 'SET #status = :accepted, cognitoSub = :sub',
        ConditionExpression: '#status <> :disabled',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':accepted': 'ACCEPTED',
          ':disabled': 'DISABLED',
          ':sub': cognitoSub,
        },
      }),
    );
  }

  async isUserDisabled(email?: string): Promise<boolean> {
    if (!email) return false;
    const invite = await this.getInvite(email);
    return invite?.status === 'DISABLED';
  }

  async getPreferences(userSub: string): Promise<UserPreferences> {
    const result = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `USER#${userSub}`, SK: 'PREFS' },
      }),
    );
    if (!result.Item) return DEFAULT_USER_PREFERENCES;
    const parsed = UserPreferencesSchema.safeParse(result.Item.preferences);
    return parsed.success ? parsed.data : DEFAULT_USER_PREFERENCES;
  }

  async savePreferences(userSub: string, prefs: UserPreferences): Promise<UserPreferences> {
    const validated = UserPreferencesSchema.parse(prefs);
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `USER#${userSub}`,
          SK: 'PREFS',
          preferences: validated,
          updatedAt: new Date().toISOString(),
        },
      }),
    );
    return validated;
  }

  async listFavorites(userSub: string): Promise<FavoriteRoute[]> {
    const result = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `USER#${userSub}`,
          ':prefix': 'FAV#',
        },
      }),
    );
    return (result.Items ?? []).map((item) => item.favorite as FavoriteRoute);
  }

  async createFavorite(userSub: string, input: CreateFavoriteRouteInput): Promise<FavoriteRoute> {
    const existing = await this.listFavorites(userSub);
    if (existing.length >= MAX_FAVORITES_PER_USER) {
      throw new Error(`Maximum of ${MAX_FAVORITES_PER_USER} favorite routes reached`);
    }

    const now = new Date().toISOString();
    const favorite: FavoriteRoute = {
      id: crypto.randomUUID(),
      name: input.name,
      origin: input.origin,
      destination: input.destination,
      createdAt: now,
      updatedAt: now,
    };

    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `USER#${userSub}`,
          SK: `FAV#${favorite.id}`,
          favorite,
        },
      }),
    );

    return favorite;
  }

  async deleteFavorite(userSub: string, favoriteId: string): Promise<void> {
    await this.doc.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: { PK: `USER#${userSub}`, SK: `FAV#${favoriteId}` },
      }),
    );
  }

  async incrementDailyQuota(
    userSub: string,
    action: 'PLAN' | 'GEO',
    limit: number,
  ): Promise<boolean> {
    const day = new Date().toISOString().slice(0, 10);
    const ttl = Math.floor(Date.now() / 1000) + 48 * 3600;
    const result = await this.doc.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `QUOTA#${userSub}#${day}`, SK: action },
        UpdateExpression: 'ADD #count :one SET #ttl = if_not_exists(#ttl, :ttl)',
        ExpressionAttributeNames: { '#count': 'count', '#ttl': 'ttl' },
        ExpressionAttributeValues: { ':one': 1, ':ttl': ttl },
        ReturnValues: 'UPDATED_NEW',
      }),
    );
    const count = Number(result.Attributes?.count ?? 1);
    return count <= limit;
  }
}

/**
 * Lightweight in-memory repository for unit tests and offline local dev server.
 */
export class InMemoryAppRepository implements AppRepository {
  readonly invites = new Map<string, InviteRecord>();
  private readonly prefs = new Map<string, UserPreferences>();
  private readonly favorites = new Map<string, FavoriteRoute[]>();
  private readonly quotas = new Map<string, number>();

  async getInvite(email: string): Promise<InviteRecord | null> {
    return this.invites.get(email.trim().toLowerCase()) ?? null;
  }

  async markInviteAccepted(email: string, cognitoSub: string): Promise<void> {
    const key = email.trim().toLowerCase();
    const record = this.invites.get(key);
    if (!record || record.status === 'DISABLED') {
      throw new Error('User is disabled or not invited');
    }
    this.invites.set(key, { ...record, status: 'ACCEPTED', cognitoSub });
  }

  async isUserDisabled(email?: string): Promise<boolean> {
    if (!email) return false;
    return this.invites.get(email.trim().toLowerCase())?.status === 'DISABLED';
  }

  async getPreferences(userSub: string): Promise<UserPreferences> {
    return this.prefs.get(userSub) ?? DEFAULT_USER_PREFERENCES;
  }

  async savePreferences(userSub: string, prefs: UserPreferences): Promise<UserPreferences> {
    const validated = UserPreferencesSchema.parse(prefs);
    this.prefs.set(userSub, validated);
    return validated;
  }

  async listFavorites(userSub: string): Promise<FavoriteRoute[]> {
    return [...(this.favorites.get(userSub) ?? [])];
  }

  async createFavorite(userSub: string, input: CreateFavoriteRouteInput): Promise<FavoriteRoute> {
    const list = this.favorites.get(userSub) ?? [];
    if (list.length >= MAX_FAVORITES_PER_USER) {
      throw new Error(`Maximum of ${MAX_FAVORITES_PER_USER} favorite routes reached`);
    }
    const now = new Date().toISOString();
    const fav: FavoriteRoute = {
      id: crypto.randomUUID(),
      name: input.name,
      origin: input.origin,
      destination: input.destination,
      createdAt: now,
      updatedAt: now,
    };
    this.favorites.set(userSub, [...list, fav]);
    return fav;
  }

  async deleteFavorite(userSub: string, favoriteId: string): Promise<void> {
    const list = this.favorites.get(userSub) ?? [];
    this.favorites.set(
      userSub,
      list.filter((item) => item.id !== favoriteId),
    );
  }

  async incrementDailyQuota(
    userSub: string,
    action: 'PLAN' | 'GEO',
    limit: number,
  ): Promise<boolean> {
    const key = `${userSub}#${action}#${new Date().toISOString().slice(0, 10)}`;
    const next = (this.quotas.get(key) ?? 0) + 1;
    this.quotas.set(key, next);
    return next <= limit;
  }
}
