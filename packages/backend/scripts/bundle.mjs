import { build } from 'esbuild';

const entryPoints = [
  'src/handlers/planTrip.ts',
  'src/handlers/geocode.ts',
  'src/handlers/userData.ts',
  'src/handlers/preSignUp.ts',
];

await build({
  entryPoints,
  outdir: 'dist/handlers',
  bundle: true,
  platform: 'node',
  target: 'node26',
  format: 'esm',
  sourcemap: true,
  minify: true,
  outExtension: { '.js': '.mjs' },
  // AWS SDK v3 is bundled in Node 26 Lambda runtime, keep external for tiny fast cold starts
  external: ['@aws-sdk/*'],
});

console.info('Bundled backend Lambda handlers for Node.js 26 -> dist/handlers/');
