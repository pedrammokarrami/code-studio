// The arena's build for the server: the same app and the same aliases, with the
// on-device vision worker's model package left external. The model package is
// installed in the browser at runtime, not on the server, so the app builds and
// serves here without it; only "Scan Game Image" needs it in the browser.
import base from './vite.config';

type Env = Record<string, string>;

export default async (env: Env) => {
  const config: Record<string, unknown> =
    typeof base === 'function' ? await (base as (value: Env) => Promise<Record<string, unknown>>)(env) : (base as Record<string, unknown>);
  const build = (config.build as Record<string, unknown>) || {};
  const rolldown = (build.rolldownOptions as Record<string, unknown>) || {};
  return {
    ...config,
    build: {
      ...build,
      rolldownOptions: {
        ...rolldown,
        external: ['@huggingface/transformers'],
      },
    },
  };
};
