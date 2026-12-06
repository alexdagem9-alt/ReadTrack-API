import { gutenbergProvider } from './gutenbergProvider.js';
import { openLibraryProvider } from './openLibraryProvider.js';

const registry = new Map();
const healthState = new Map();

export function registerProvider(provider) {
  if (!provider || !provider.id) {
    throw new Error('Book provider must define a unique id');
  }
  registry.set(provider.id, provider);
  if (!healthState.has(provider.id)) {
    healthState.set(provider.id, {
      provider: provider.id,
      name: provider.name || provider.id,
      supportsFullText: Boolean(provider.supportsFullText),
      lastSuccessAt: null,
      lastErrorAt: null,
      lastError: null,
      lastLatencyMs: null,
      consecutiveFailures: 0,
    });
  }
}

export function getProvider(id) {
  return registry.get(id) || null;
}

export function listProviders() {
  return Array.from(registry.values());
}

export function recordProviderSuccess(providerId, latencyMs) {
  const prev = healthState.get(providerId) || { provider: providerId };
  healthState.set(providerId, {
    ...prev,
    lastSuccessAt: new Date().toISOString(),
    lastError: null,
    lastLatencyMs: latencyMs,
    consecutiveFailures: 0,
  });
}

export function recordProviderError(providerId, errorMessage, latencyMs) {
  const prev = healthState.get(providerId) || { provider: providerId, consecutiveFailures: 0 };
  healthState.set(providerId, {
    ...prev,
    lastErrorAt: new Date().toISOString(),
    lastError: errorMessage,
    lastLatencyMs: latencyMs,
    consecutiveFailures: (prev.consecutiveFailures || 0) + 1,
  });
}

export function getProviderHealthSnapshot() {
  return Array.from(healthState.values());
}

// Register default built-in authorized providers
registerProvider(gutenbergProvider);
registerProvider(openLibraryProvider);
