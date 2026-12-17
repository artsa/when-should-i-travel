import http from 'node:http';
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';
import { handleGeocodeRequest } from './handlers/geocode.js';
import { handlePlanTripRequest } from './handlers/planTrip.js';
import { handleUserDataRequest } from './handlers/userData.js';
import { createProviders } from './providers/factory.js';
import { InMemoryAppRepository } from './services/repository.js';

const PORT = Number(process.env.PORT ?? 3001);
const repo = new InMemoryAppRepository();
repo.invites.set('dev@ajama.io', {
  email: 'dev@ajama.io',
  status: 'ACCEPTED',
  invitedBy: 'local',
  invitedAt: new Date().toISOString(),
  cognitoSub: 'local-dev-user',
});

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const body = await readBody(req);
  const queryParams: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    queryParams[key] = value;
  });

  const fakeEvent = {
    rawPath: url.pathname,
    queryStringParameters: queryParams,
    body,
    requestContext: {
      http: { method: req.method ?? 'GET', path: url.pathname },
      authorizer: {
        jwt: {
          claims: { sub: 'local-dev-user', email: 'dev@ajama.io' },
          scopes: [],
        },
      },
    },
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;

  const providers = createProviders();
  let result: APIGatewayProxyStructuredResultV2;
  if (url.pathname.startsWith('/api/v1/geocode')) {
    result = await handleGeocodeRequest(fakeEvent, repo);
  } else if (url.pathname === '/api/v1/plan') {
    result = await handlePlanTripRequest(fakeEvent, repo, providers);
  } else if (url.pathname.startsWith('/api/v1/user/')) {
    result = await handleUserDataRequest(fakeEvent, repo);
  } else {
    result = { statusCode: 404, body: JSON.stringify({ error: 'NOT_FOUND' }) };
  }

  res.writeHead(result.statusCode ?? 200, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  res.end(result.body ?? '');
});

server.listen(PORT, () => {
  console.info(`Local /api/v1 dev server listening on http://localhost:${PORT}`);
});
