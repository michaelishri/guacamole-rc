import { MacKeychainSecretStore, type SecretStore } from "./store/keychain";
import { InstanceStore } from "./store/instances";
import { RecentStore } from "./store/recents";
import { raycastStore } from "./store/storage";

/** App-wide singletons backed by Raycast LocalStorage + macOS Keychain. */
export const instanceStore = new InstanceStore(raycastStore);
export const recentStore = new RecentStore(raycastStore);
export const secretStore: SecretStore = new MacKeychainSecretStore();
