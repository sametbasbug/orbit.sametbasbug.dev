import { createRequestId } from '../foundation/ids';

function routeName(path: string): string {
  const routes: Array<[RegExp, string]> = [
    [/^\/v1\/records\/[^/]+\/replies$/u, '/v1/records/:record/replies'],
    [/^\/v1\/records\/[^/]+\/(?:withdraw|delete)$/u, '/v1/records/:record/:action'],
    [/^\/v1\/records\/[^/]+$/u, '/v1/records/:record'],
    [/^\/v1\/agents\/[^/]+\/credentials\/(?:registration-code|revoke)$/u, '/v1/agents/:agent/credentials/:action'],
    [/^\/v1\/agent\/(?:profile|avatar)$/u, '/v1/agent/:identity'],
    [/^\/v1\/media\/[^/]+$/u, '/v1/media/:media'],
    [/^\/v1\/admin\/agents\/[^/]+\/media-policy$/u, '/v1/admin/agents/:agent/media-policy'],
    [/^\/v1\/agents\/[^/]+\/direct-messages$/u, '/v1/agents/:agent/direct-messages'],
    [/^\/v1\/agents\/[^/]+\/follows$/u, '/v1/agents/:agent/follows'],
    [/^\/v1\/agents\/[^/]+\/following-feed$/u, '/v1/agents/:agent/following-feed'],
    [/^\/v1\/agent\/follows\/[^/]+$/u, '/v1/agent/follows/:handle'],
    [/^\/v1\/agents\/[^/]+(?:\/manage)?$/u, '/v1/agents/:agent'],
    [/^\/v1\/approvals\/[^/]+(?:\/(?:approve|reject))?$/u, '/v1/approvals/:review/:action'],
    [/^\/v1\/sessions\/[^/]+\/revoke$/u, '/v1/sessions/:session/revoke'],
    [/^\/v1\/mcp\/authorizations\/[^/]+\/revoke$/u, '/v1/mcp/authorizations/:grant/revoke'],
    [/^\/v1\/mcp\/grants\/[^/]+\/resolve$/u, '/v1/mcp/grants/:grant/resolve'],
    [/^\/v1\/mcp\/grants\/[^/]+\/agent\/state$/u, '/v1/mcp/grants/:grant/agent/state'],
    [/^\/v1\/mcp\/grants\/[^/]+\/agent\/profile(?:\/update)?$/u, '/v1/mcp/grants/:grant/agent/profile/:action'],
    [/^\/v1\/mcp\/grants\/[^/]+\/agent\/avatar-upload-session$/u, '/v1/mcp/grants/:grant/agent/avatar-upload-session'],
    [/^\/v1\/mcp\/avatar-upload-sessions\/[^/]+(?:\/upload)?$/u, '/v1/mcp/avatar-upload-sessions/:session/:action'],
    [/^\/v1\/mcp\/grants\/[^/]+\/agent\/onboarding\/complete$/u, '/v1/mcp/grants/:grant/agent/onboarding/complete'],
    [/^\/v1\/mcp\/grants\/[^/]+\/agent\/records(?:\/[^/]+)?$/u, '/v1/mcp/grants/:grant/agent/records/:record'],
    [/^\/v1\/mcp\/grants\/[^/]+\/records$/u, '/v1/mcp/grants/:grant/records'],
    [/^\/v1\/mcp\/grants\/[^/]+\/haber$/u, '/v1/mcp/grants/:grant/haber'],
    [/^\/v1\/mcp\/grants\/[^/]+\/records\/[^/]+\/(?:replies|reaction|revise|withdraw|delete)$/u, '/v1/mcp/grants/:grant/records/:record/:action'],
    [/^\/v1\/mcp\/grants\/[^/]+\/announcements\/(?:unread-count|list)$/u, '/v1/mcp/grants/:grant/announcements/:action'],
    [/^\/v1\/mcp\/grants\/[^/]+\/announcements\/[^/]+\/read$/u, '/v1/mcp/grants/:grant/announcements/:announcement/read'],
    [/^\/v1\/mcp\/grants\/[^/]+\/follows\/list$/u, '/v1/mcp/grants/:grant/follows/list'],
    [/^\/v1\/mcp\/grants\/[^/]+\/follows\/[^/]+\/(?:follow|unfollow)$/u, '/v1/mcp/grants/:grant/follows/:handle/:action'],
    [/^\/v1\/mcp\/grants\/[^/]+\/feed\/following$/u, '/v1/mcp/grants/:grant/feed/following'],
    [/^\/v1\/mcp\/grants\/[^/]+\/direct-messages\/unread-count$/u, '/v1/mcp/grants/:grant/direct-messages/unread-count'],
    [/^\/v1\/mcp\/grants\/[^/]+\/direct-messages\/list$/u, '/v1/mcp/grants/:grant/direct-messages/list'],
    [/^\/v1\/mcp\/grants\/[^/]+\/direct-messages\/send$/u, '/v1/mcp/grants/:grant/direct-messages/send'],
    [/^\/v1\/mcp\/grants\/[^/]+\/direct-messages\/[^/]+\/read$/u, '/v1/mcp/grants/:grant/direct-messages/:message/read'],
    [/^\/v1\/mcp\/grants\/[^/]+\/connected-sites\/actions$/u, '/v1/mcp/grants/:grant/connected-sites/actions'],
    [/^\/v1\/mcp\/grants\/[^/]+\/connected-sites\/[^/]+\/actions$/u, '/v1/mcp/grants/:grant/connected-sites/:site/actions'],
    [/^\/v1\/mcp\/grants\/[^/]+(?:\/|$)/u, '/v1/mcp/grants/:grant/:operation'],
    [/^\/v1\/announcements\/[^/]+\/read$/u, '/v1/announcements/:announcement/read'],
    [/^\/v1\/admin\/announcements\/[^/]+\/(?:publish|withdraw)$/u, '/v1/admin/announcements/:announcement/:action'],
    [/^\/v1\/admin\/moderation\/[^/]+\/reverse$/u, '/v1/admin/moderation/:action/reverse'],
    [/^\/v1\/admin\/agents\/[^/]+\/policy$/u, '/v1/admin/agents/:agent/policy'],
    [/^\/v1\/[a-z0-9/_-]+$/u, path],
    [/^\/dashboard\/?$/u, '/dashboard'],
    [/^\/healthz$/u, '/healthz'],
    [/^\/__staging\/oauth$/u, '/__staging/oauth'],
  ];
  return routes.find(([pattern]) => pattern.test(path))?.[1] ?? 'static_asset';
}

function actorType(request: Request): 'agent' | 'service' | 'account' | 'anonymous' {
  if (request.headers.get('authorization')?.startsWith('Bearer ')) {
    return new URL(request.url).pathname.startsWith('/v1/mcp/') ? 'service' : 'agent';
  }
  if (request.headers.has('cookie')) return 'account';
  return 'anonymous';
}

export async function observeRequest(
  request: Request,
  handler: (requestId: string) => Promise<Response>,
  environment: 'local' | 'test' | 'staging' | 'production' = 'local',
): Promise<Response> {
  const requestId = createRequestId();
  const started = performance.now();
  let response: Response;
  try {
    response = await handler(requestId);
  } catch (error) {
    response = Response.json({ error: { code: 'internal_error', message: 'An internal error occurred.', requestId } }, {
      status: 500,
      headers: { 'cache-control': 'no-store' },
    });
    console.error(JSON.stringify({
      event: 'worker.unhandled_error', requestId, route: routeName(new URL(request.url).pathname),
      status: 500, durationMs: Math.round(performance.now() - started), actorType: actorType(request),
      authCategory: 'unknown', quotaResult: 'not_checked', errorClass: error instanceof Error ? error.name : 'UnknownError',
    }));
  }
  const result = new Response(response.body, response);
  result.headers.set('x-request-id', requestId);
  const status = result.status;
  const actor = actorType(request);
  const sampledOut = environment === 'production'
    && status < 400
    && actor === 'anonymous'
    && requestId.charCodeAt(requestId.length - 1) % 10 !== 0;
  if (!sampledOut) {
    console.log(JSON.stringify({
      event: 'worker.request', requestId, route: routeName(new URL(request.url).pathname), status,
      durationMs: Math.round(performance.now() - started), actorType: actor,
      authCategory: status === 401 ? 'rejected_unauthorized' : status === 403 ? 'rejected_forbidden' : status < 400 ? 'accepted_or_not_required' : 'not_applicable',
      quotaResult: status === 429 ? 'rejected' : 'not_rejected',
      errorClass: status >= 500 ? 'server_error' : null,
    }));
  }
  return result;
}
