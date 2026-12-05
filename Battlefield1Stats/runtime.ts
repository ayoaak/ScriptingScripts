import { createClient } from "./core/client";
import { LEGACY_KEY, Session, STORAGE_KEY } from "./core/session";
export function createSession() {
  return new Session(createClient((url, options) => fetch(url, options), Date.now, {
    get: () => Storage.get<unknown>("battlefield.intel.cooldowns.v1"),
    set: value => Storage.set("battlefield.intel.cooldowns.v1", value),
  }), {
    get: () => Storage.get<unknown>(STORAGE_KEY),
    legacy: () => Storage.get<unknown>(LEGACY_KEY),
    set: value => Storage.set(STORAGE_KEY, value),
  });
}
