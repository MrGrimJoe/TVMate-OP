import type {
  TokenAdapter,
  TokenParseResult,
  TokenResolutionResult,
} from '../types/media';

/**
 * Extension point for future specialized token specifications.
 * No synthetic token syntax or fake validation is implemented here;
 * unknown tokens remain intact until an authorized TokenAdapter is registered.
 */
class TokenAdapterRegistryImpl {
  private adapters = new Map<string, TokenAdapter>();

  register(adapter: TokenAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  unregister(adapterId: string): void {
    this.adapters.delete(adapterId);
  }

  listAdapters(): TokenAdapter[] {
    return Array.from(this.adapters.values());
  }

  findAdapter(input: string): TokenAdapter | null {
    const trimmed = input.trim();
    if (!trimmed) return null;
    for (const adapter of this.adapters.values()) {
      try {
        if (adapter.canHandle(trimmed)) {
          return adapter;
        }
      } catch {
        // Ignore faulty third-party adapter check
      }
    }
    return null;
  }

  async resolveInput(input: string): Promise<{
    handled: boolean;
    adapter?: TokenAdapter;
    parsed?: TokenParseResult;
    resolution?: TokenResolutionResult;
    rawPreserved: string;
    message: string;
  }> {
    const trimmed = input.trim();
    const adapter = this.findAdapter(trimmed);

    if (!adapter) {
      return {
        handled: false,
        rawPreserved: trimmed,
        message:
          'No specialized TokenAdapter is currently registered for this input. The raw token has been preserved intact without alteration.',
      };
    }

    const parsed = await adapter.parse(trimmed);
    const validation = await adapter.validate(parsed);
    if (!validation.valid) {
      return {
        handled: true,
        adapter,
        parsed,
        rawPreserved: trimmed,
        message: validation.reason || 'Token validation failed.',
      };
    }

    const resolution = await adapter.resolveSource(parsed);
    return {
      handled: true,
      adapter,
      parsed,
      resolution,
      rawPreserved: trimmed,
      message: resolution.error || 'Token resolved via registered adapter.',
    };
  }
}

export const tokenAdapterRegistry = new TokenAdapterRegistryImpl();
