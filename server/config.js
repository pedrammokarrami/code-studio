import path from 'node:path';

/**
 * Runtime configuration.
 *
 * Secrets only ever live here and in the persisted settings file. They are never
 * sent to the browser: the API answers with `hasApiKey: true/false` instead.
 */
export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 8080),
    dataDir: path.resolve(env.DATA_DIR || path.join(process.cwd(), 'data')),
    concurrency: Math.max(1, Math.min(8, Number(env.FACTORY_CONCURRENCY || 3))),
    maxRetries: Math.max(0, Math.min(6, Number(env.FACTORY_MAX_RETRIES || 2))),
    agentDriver: env.FACTORY_AGENT_DRIVER || 'auto',
    researchOffline: env.FACTORY_RESEARCH_OFFLINE === '1',
    provider: {
      label: env.PROVIDER_LABEL || 'OpenAI-compatible endpoint',
      baseUrl: env.PROVIDER_BASE_URL || '',
      model: env.PROVIDER_MODEL || '',
      apiKey: env.PROVIDER_API_KEY || '',
    },
    githubToken: env.GITHUB_TOKEN || '',
  };
}

export const PROVIDER_HELP = {
  label: 'Model provider',
  detail:
    'Any OpenAI-compatible endpoint (base URL + model + key), a local inference server, or a provider adapter you already run. ' +
    'freecode.sh is not integrated by guesswork: put its documented endpoint and key here if it publishes one. ' +
    'Leave it empty and the factory uses its built-in blueprint agents, which need no provider at all.',
};
