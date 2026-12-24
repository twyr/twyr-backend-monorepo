/**
 * Imports for this file
 *
 * @category REST API Server/Ingress Surfaces
 * @subcategory REST API/Koa Middlewares
 *
 * @ignore
 */
import http from 'node:http';

import convertHrtime from 'convert-hrtime';

import { errorSerializer } from '@twyr/error-serializer';

const AUDIT_LOG_IGNORE_PATHS = [
	'/api/v1/health',
	'/api/v1/users/session-manager/validate-session'
];

// Keep diagnostics without copying arbitrary driver or Joi properties into logs.
function diagnosticDetails(serialized) {
	const { code, message, location, stack, cause, errors } = serialized;
	return {
		code,
		message,
		location,
		stack,
		cause:
			cause && typeof cause === 'object'
				? diagnosticDetails(cause)
				: undefined,
		errors: errors?.map(diagnosticDetails)
	};
}

/**
 * @category REST API Server/Ingress Surfaces
 * @subcategory REST API/Koa Middlewares
 *
 * @memberof RestApi
 * @static
 * @public
 * @function
 * @name createAuditLogMiddleware
 *
 * @param {object} dependencies - Dependencies for request audit logging.
 * @param {object} dependencies.iocContainer - Container exposing Logger and Audit repositories.
 *
 * @returns {Function} Async Koa middleware that records request and response metadata.
 *
 * @description
 * Creates Koa middleware that measures request duration, captures errors and
 * request/response metadata, and publishes an audit record. Successful health
 * and user session probes are excluded from publication.
 */
export function createAuditLogMiddleware(dependencies) {
	const { iocContainer } = dependencies ?? {};

	// Reporting must not create a second unhandled rejection if Logger is down.
	async function reportFailure() {
		const message = 'Request audit publication failed';
		try {
			const logger = await iocContainer.resolve('Logger');
			await logger.error(message);
		} catch {
			console.error(message);
		}
	}

	async function publish(record) {
		const auditRepository = await iocContainer.resolve('Audit');
		await auditRepository.publish(record);
	}

	/**
	 * @category REST API Server/Ingress Surfaces
	 * @subcategory REST API/Koa Middlewares
	 *
	 * @memberof createAuditLogMiddleware
	 * @async
	 * @inner
	 * @private
	 * @function
	 * @name auditLog
	 *
	 * @param {object} ctxt - Koa request context.
	 * @param {Function} next - Next Koa middleware.
	 *
	 * @returns {Promise<void>} Resolves after the request is handled and audit publication is scheduled or skipped.
	 *
	 * @description
	 * Runs downstream middleware, captures timing and response details, and
	 * publishes an audit record unless the request is an excluded successful probe.
	 */
	return async function auditLog(ctxt, next) {
		const startTime = process.hrtime.bigint();
		const started = Date.now();
		let failure;
		try {
			await next();
		} catch (error) {
			if (!ctxt.state.errorResponseWritten) throw error;
			failure = error;
		}

		// Keep audit work separate from downstream errors and response handling.
		try {
			if (
				AUDIT_LOG_IGNORE_PATHS.includes(ctxt.path) &&
				ctxt.status < 400 &&
				!failure
			)
				return;

			let diagnostic = ctxt.status >= 400;
			if (failure instanceof Error) {
				try {
					diagnostic = diagnosticDetails(errorSerializer(failure));
				} catch {
					diagnostic = {
						message: 'Unable to serialize request error'
					};
				}
			}

			// Snapshot only metadata. A raw URL can include tokens and path parameters.
			const record = {
				id: ctxt.state.id,
				start_time: started,
				end_time: Date.now(),
				duration_in_ms: convertHrtime(
					process.hrtime.bigint() - startTime
				).milliseconds,
				user: {
					id: ctxt.state.user?.id,
					role:
						ctxt.session?.passport?.user?.role ??
						ctxt.state.user?.role
				},
				'request-meta': {
					method: ctxt.request.method,
					route: ctxt._matchedRoute
				},
				'response-meta': {
					status: {
						code: ctxt.status,
						message: http.STATUS_CODES[ctxt.status]
					}
				},
				error: diagnostic
			};
			// MongoDB latency must not hold up the HTTP response.
			void publish(record).catch(reportFailure);
		} catch {
			void reportFailure();
		}
	};
}
