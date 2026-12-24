/* eslint-disable security/detect-object-injection */
/**
 * Imports for this file
 *
 * @category REST API Server/Repositories/Runtime
 * @subcategory Audit
 *
 * @ignore
 */
import http from 'node:http';
import safeJsonStringify from 'safe-json-stringify';

import { Mutex } from 'async-mutex';

import { EVASBaseRepository } from '@twyr/framework-classes';
import { EVASBaseFactory } from '@twyr/framework-classes';

import ModelFactory from './audit-trail-model.js';

// Never forward arbitrary metadata, messages, or stack text to either sink.
function identifier(value) {
	if (typeof value === 'number' && Number.isFinite(value)) return value;
	if (typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/u.test(value))
		return value;
}

function errorSummary(error, depth = 0) {
	if (typeof error === 'boolean') return error;
	if (!error || depth >= 8) return undefined;
	return {
		code: identifier(error.code),
		cause: errorSummary(error.cause, depth + 1),
		errors: Array.isArray(error.errors)
			? error.errors.map((child) => errorSummary(child, depth + 1))
			: undefined
	};
}

/**
 * @category REST API Server/Repositories/Runtime
 * @subcategory Audit
 *
 * @class
 * @name Audit
 * @extends EVASBaseRepository
 *
 * @param {string} [location] - __dirname for this file in CJS, basically
 * @param {object} [iocContainer] - IoC module providing DI repositories
 * @param {object} [configuration] - requested repository configuration
 *
 * @classdesc The Audit Repository Class.
 */
class Audit extends EVASBaseRepository {
	// #region Constructor
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Audit
	 *
	 * @ignore
	 */
	constructor(location, iocContainer, configuration) {
		super(location, iocContainer, configuration);
	}
	// #endregion

	// #region Lifecycle Methods
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Audit
	 *
	 * @memberof Audit
	 * @async
	 * @instance
	 * @override
	 * @function
	 * @name load
	 *
	 * @returns {null} - Nothing
	 *
	 * @description
	 * To be overridden by artifact implementations - for implementing custom
	 * start logic
	 */
	async load() {
		await super.load();

		// Merge audit configuration and determine whether database persistence is enabled.
		const configuration = await this._mergeConfiguration({});
		this.#auditEnabled = configuration.enable ?? false;
	}

	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Audit
	 *
	 * @memberof Audit
	 * @async
	 * @instance
	 * @override
	 * @function
	 * @name unload
	 *
	 * @returns {null} - Nothing
	 *
	 * @description
	 * To be overridden by artifact implementations - for implementing custom
	 * stop logic
	 */
	async unload() {
		await super.unload();
	}
	// #endregion

	// #region Interface API
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Audit
	 *
	 * @memberof Audit
	 * @async
	 * @instance
	 * @function
	 * @name publish
	 *
	 * @param {object} auditData - The data to be sent for future auditing.
	 *
	 * @returns {Promise<void>} Resolves after the enabled audit sinks finish.
	 *
	 * @description
	 * Publishes only selected metadata to debug logging and MongoDB.
	 */
	async publish(auditData) {
		const auditPayload = this.#cleanBeforePublish(auditData);
		// A failed debug sink must not prevent an enabled database write.
		try {
			const logger = await this.iocContainer.resolve('Logger');
			await logger.debug(
				`Audit Payload: ${safeJsonStringify(auditPayload, undefined, '\t')}\n`
			);
		} catch {
			console.error('Audit debug logging failed');
		}
		if (!this.#auditEnabled) return;

		// Step 3: Convert timestamps for database persistence.
		auditPayload['start_time'] = new Date(auditPayload['start_time']);
		auditPayload['end_time'] = new Date(auditPayload['end_time']);

		// Step 4: Prepare the audit document using the MongoDB connection.
		const connectionInstance = await this.iocContainer.resolve('MongoDB');

		const UserAuditTrailModel =
			await ModelFactory.createInstance(connectionInstance);

		const userAuditTrailModel = new UserAuditTrailModel(auditPayload);

		// Let the publishing caller observe persistence failures.
		await userAuditTrailModel.save();

		// TODO: Send to an actual Audit Server
		// The "actual" audit server should take care of
		// storing the audit trail in the chosen log store -
		// ClickHouse
	}
	// #endregion

	// #region Getters / Setters
	/**
	 * Exposes the audit publishing API registered in the IoC container.
	 *
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Audit
	 *
	 * @memberof Audit
	 * @instance
	 * @readonly
	 * @member {object}
	 * @name interface
	 * @returns {object} Bound audit publishing methods.
	 */
	get interface() {
		return {
			publish: this.publish.bind(this)
		};
	}
	// #endregion

	// #region Private Methods
	/**
	 * Builds an independent record shared by the debug and database sinks.
	 *
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Audit
	 *
	 * @memberof Audit
	 * @instance
	 * @private
	 * @function
	 * @name #cleanBeforePublish
	 *
	 * @param {object} auditPayload - Audit payload to sanitize.
	 * @returns {object} The sanitized payload.
	 */
	#cleanBeforePublish(auditPayload) {
		const request = auditPayload['request-meta'];
		const status = auditPayload['response-meta']?.status?.code;
		const route = request?.route;
		return {
			id: identifier(auditPayload.id),
			start_time: Number.isFinite(auditPayload.start_time)
				? auditPayload.start_time
				: undefined,
			end_time: Number.isFinite(auditPayload.end_time)
				? auditPayload.end_time
				: undefined,
			duration_in_ms: Number.isFinite(auditPayload.duration_in_ms)
				? auditPayload.duration_in_ms
				: undefined,
			user: {
				id: identifier(auditPayload.user?.id),
				role: identifier(auditPayload.user?.role)
			},
			'request-meta': {
				method: identifier(request?.method),
				url:
					typeof route === 'string'
						? route.split(/[?#]/u, 1)[0]
						: undefined
			},
			'response-meta': {
				status: Number.isInteger(status)
					? { code: status, message: http.STATUS_CODES[status] }
					: undefined
			},
			error: errorSummary(auditPayload.error)
		};
	}
	// #endregion

	// #region Private Fields
	#auditEnabled = false;
	// #endregion
}

/**
 * @category REST API Server/Repositories/Runtime
 * @subcategory Audit
 *
 * @class
 * @name AuditRepositoryFactory
 * @extends EVASBaseFactory
 *
 * @classdesc The Audit Repository Class Factory.
 */
export default class AuditRepositoryFactory extends EVASBaseFactory {
	// #region Constructor
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Audit
	 *
	 * @ignore
	 */
	constructor() {
		super();
	}
	// #endregion

	// #region Lifecycle API
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Audit
	 *
	 * @memberof AuditRepositoryFactory
	 * @async
	 * @static
	 * @override
	 * @function
	 * @name createInstance
	 *
	 * @param {object} [configuration] - requested repository configuration
	 * @param {object} [iocContainer] - IoC Container providing DI Repositories
	 *
	 * @returns {Audit} - The Audit repository instance.
	 */
	static async createInstances(configuration, iocContainer) {
		// Create or reuse the loaded instance under the factory lock.
		const scope = configuration ?? 'server';
		await AuditRepositoryFactory.#mutex.runExclusive(async () => {
			if (!AuditRepositoryFactory.#auditInstances.has(scope)) {
				const auditInstance = new Audit(
					AuditRepositoryFactory['$disk_unc'],
					iocContainer,
					scope
				);

				await auditInstance.load();
				AuditRepositoryFactory.#auditInstances.set(
					scope,
					auditInstance
				);
			}
		});

		return AuditRepositoryFactory.#auditInstances.get(scope).interface;
	}

	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Audit
	 *
	 * @memberof AuditRepositoryFactory
	 * @async
	 * @static
	 * @override
	 * @function
	 * @name destroyInstances
	 *
	 * @param {object} [configuration] - requested repository configuration
	 *
	 * @returns {undefined} - Nothing.
	 *
	 * @description Clears the cached {Audit} instances
	 */
	static async destroyInstances(configuration) {
		// Unload and release cached instances under the factory lock.
		await AuditRepositoryFactory.#mutex.runExclusive(async () => {
			const scope = configuration ?? 'server';
			// Unload only the requested configuration when one is supplied.
			if (configuration) {
				if (!AuditRepositoryFactory.#auditInstances.has(scope)) return;

				const auditInstance =
					AuditRepositoryFactory.#auditInstances.get(scope);
				await auditInstance.unload();

				AuditRepositoryFactory.#auditInstances.delete(scope);
				return;
			}

			// Otherwise, unload all configurations before clearing the cache.
			const destroyResolutions = [];
			AuditRepositoryFactory.#auditInstances.forEach((auditInstance) => {
				destroyResolutions.push(auditInstance.unload());
			});

			await Promise.allSettled(destroyResolutions);
			AuditRepositoryFactory.#auditInstances.clear();

			return;
		});
	}
	// #endregion

	// #region Getters
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Audit
	 *
	 * @memberof AuditRepositoryFactory
	 * @async
	 * @static
	 * @override
	 * @function
	 * @name RepositoryName
	 *
	 * @returns {string} - Name of this repository.
	 *
	 * @description
	 * Returns the name of this repository - Audit
	 */
	static get RepositoryName() {
		return 'Audit';
	}
	// #endregion

	// #region Private Static Members
	static #auditInstances = new Map();
	static #mutex = new Mutex();
	// #endregion
}
