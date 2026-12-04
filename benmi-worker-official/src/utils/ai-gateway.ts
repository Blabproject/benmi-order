import type { Env } from '../types/env';

export type AiGatewayFeature =
  | 'analytics_chat'
  | 'clef_gatekeeper'
  | 'voice_transcribe'
  | 'menu_ai_translate';

export function buildAiGatewayRunOptions(
  env: Pick<Env, 'AI_GATEWAY_ID' | 'BUILD_ENVIRONMENT'>,
  tenantId: string,
  feature: AiGatewayFeature
): { gateway: { id: string; skipCache: boolean; metadata: Record<string, string> } } | undefined {
  const gatewayId = String(env.AI_GATEWAY_ID || '').trim();
  if (!gatewayId) return undefined;
  return {
    gateway: {
      id: gatewayId,
      skipCache: true,
      metadata: {
        tenant_id: tenantId,
        environment: env.BUILD_ENVIRONMENT || 'unknown',
        feature,
      },
    },
  };
}
