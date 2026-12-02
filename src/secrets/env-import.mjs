// Secret settings of plugins come from <PREFIX>_SECRET_<PLUGIN>_<KEY> (or the _FILE twin) and are copied into the vault at
// start. An unchanged value writes nothing. The value is never logged, returned or audited.
import { pluginSecretEnvName, readEnvValue } from '../config/index.mjs';
import { VaultError } from './keyring.mjs';

/**
 * declarations: [{ owner, key }] for every secret setting that an active plugin declares.
 * @param {{
 *   store: { transaction: Function },
 *   vault: { put: Function, get: Function },
 *   audit: { record: Function },
 *   env: NodeJS.ProcessEnv | Record<string, string | undefined>,
 *   declarations: { owner: string, key: string }[],
 *   actor?: { type: string, id?: string },
 *   readFile?: (path: string, encoding?: string) => string,
 *   requestId?: string,
 * }} input
 */
export async function importSecretsFromEnv({
  store,
  vault,
  audit,
  env,
  declarations,
  actor = { type: 'system' },
  readFile,
  requestId,
}) {
  /** @type {Map<string, { owner: string, key: string }>} */
  const names = new Map();
  for (const item of declarations) {
    const variable = pluginSecretEnvName(item.owner, item.key);
    if (names.has(variable)) {
      const other = names.get(variable);
      throw new VaultError(
        'vault_env_ambiguous',
        `secrets ${other?.owner}/${other?.key} and ${item.owner}/${item.key} map to the same variable ${variable}`,
      );
    }
    names.set(variable, item);
  }
  /** @type {{ imported: { owner: string, key: string }[], unchanged: { owner: string, key: string }[], absent: { owner: string, key: string }[] }} */
  const result = { imported: [], unchanged: [], absent: [] };
  /** @type {{ item: { owner: string, key: string }, value: string }[]} */
  const found = [];
  for (const [variable, item] of names) {
    const read = readEnvValue(env, variable, { readFile });
    if (read.problem) throw new VaultError('vault_env_invalid', `${item.owner}/${item.key}: ${read.problem}`);
    if (read.value === null) result.absent.push({ owner: item.owner, key: item.key });
    else found.push({ item, value: read.value });
  }
  if (found.length === 0) return result;
  await store.transaction(async (tx) => {
    for (const { item, value } of found) {
      const current = await vault.get(tx, { owner: item.owner, name: item.key });
      if (current === value) {
        result.unchanged.push({ owner: item.owner, key: item.key });
        continue;
      }
      await vault.put(tx, { owner: item.owner, name: item.key, plaintext: value });
      await audit.record(tx, {
        actor,
        action: 'secret.change',
        target: `${item.owner}/${item.key}`,
        requestId,
        details: { owner: item.owner, name: item.key, source: 'environment' },
      });
      result.imported.push({ owner: item.owner, key: item.key });
    }
  });
  return result;
}
