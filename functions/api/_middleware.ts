import { guardApiRequest, type ApiGuardContext } from '../_shared/apiGuard';

export const onRequest = (context: ApiGuardContext) =>
	guardApiRequest({
		request: context.request,
		env: context.env,
		next: () => context.next(),
		waitUntil: promise => context.waitUntil?.(promise),
	});
