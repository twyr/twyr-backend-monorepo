/**
 * Imports for this file
 *
 * @category REST API Server/Repositories/Runtime
 * @subcategory Cache
 *
 * @ignore
 */
import { Buffer } from 'node:buffer';

import safeJsonStringify from 'safe-json-stringify';

import { GlideClient, GlideMonitorClient } from '@valkey/valkey-glide';
import { Mutex } from 'async-mutex';

import { EVASBaseRepository } from '@twyr/framework-classes';
import { EVASBaseFactory } from '@twyr/framework-classes';

/**
 * Magic Number constants
 *
 * @category REST API Server/Repositories/Runtime
 * @subcategory Cache
 *
 * @ignore
 */
const DEFAULT_VALKEY_HOST = '127.0.0.1';
const DEFAULT_VALKEY_PORT = 6379;
const DEFAULT_VALKEY_DATABASE = 0;

const DEFAULT_MAX_RETRY_COUNT = 5;
const DEFAULT_RETRY_BASE_DELAY_MS = 250;

/**
 * @category REST API Server/Repositories/Runtime
 * @subcategory Cache
 *
 * @class
 * @name Cache
 * @extends EVASBaseRepository
 *
 * @param {string} [location] - __dirname for this file in CJS, basically
 * @param {object} [iocContainer] - IoC module providing DI repositories
 * @param {object} [configuration] - requested repository configuration
 *
 * @classdesc The Cache Repository Class.
 */
class Cache extends EVASBaseRepository {
	// #region Constructor
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Cache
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
	 * @subcategory Cache
	 *
	 * @memberof Cache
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

		// Step 1: Setup the configuration
		const defaultConfiguration = {
			socket: {
				host: DEFAULT_VALKEY_HOST,
				port: DEFAULT_VALKEY_PORT,
				database: DEFAULT_VALKEY_DATABASE
			}
		};

		const configuration =
			await this._mergeConfiguration(defaultConfiguration);

		const host = configuration?.socket?.host ?? DEFAULT_VALKEY_HOST;
		const port = Number(configuration?.socket?.port ?? DEFAULT_VALKEY_PORT);
		const username = configuration?.username;
		const password = configuration?.password;
		const databaseId = configuration?.databaseId ?? DEFAULT_VALKEY_DATABASE;
		const useTLS = Boolean(configuration?.useTLS ?? false);
		const tlsConfiguration = configuration?.tlsConfiguration;

		const glideConfiguration = {
			addresses: [{ host, port }],
			useTLS,
			...(tlsConfiguration
				? {
						advancedConfiguration: {
							tlsConfiguration
						}
					}
				: {}),
			connectionBackoff: {
				numberOfRetries: DEFAULT_MAX_RETRY_COUNT,
				factor: DEFAULT_RETRY_BASE_DELAY_MS,
				exponentBase: 2
			},
			...(databaseId > 0 ? { databaseId } : {}),
			...(password
				? {
						credentials: {
							...(username ? { username } : {}),
							password
						}
					}
				: {})
		};

		// Step 2: Setup the client
		this.#valkey = await GlideClient.createClient(glideConfiguration);

		// Step 3: In non-production environments, setup the optional command
		// monitor for logging Valkey commands.
		if (serverEnvironment === 'production') return;

		this.#monitor = await GlideMonitorClient.create(
			glideConfiguration,
			(line) => {
				return this.#logValkeyCommands(
					line.db,
					line.command,
					line.args
				);
			}
		);
	}

	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Cache
	 *
	 * @memberof Cache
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
		// Disconnect the optional command monitor.
		if (this.#monitor) {
			await this.#monitor.close();
			this.#monitor = undefined;
		}

		// Disconnect the Valkey client before unloading the repository.
		if (this.#valkey) {
			await this.#valkey.close();
			this.#valkey = undefined;
		}

		await super.unload();
	}
	// #endregion

	// #region Getters / Setters
	/**
	 * Exposes the connected Valkey client instance.
	 *
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Cache
	 *
	 * @memberof Cache
	 * @instance
	 * @readonly
	 * @member {object}
	 * @name interface
	 * @returns {object} The connected Valkey client.
	 */
	get interface() {
		return this.#valkey;
	}
	// #endregion

	// #region Private Methods
	async #logValkeyCommands(db, command, args) {
		// Forward the diagnostic event to the shared logger.
		const logger = await this.iocContainer.resolve('Logger');
		logger.debug(
			`${this.name}#logValkeyCommands: ${safeJsonStringify(
				{ db, command, args },
				undefined,
				'\t'
			)}`
		);
	}
	// #endregion

	// #region Private Fields
	#valkey = undefined;
	#monitor = undefined;
	// #endregion
}

/**
 * @category REST API Server/Repositories/Runtime
 * @subcategory Cache
 *
 * @class
 * @name CacheRepositoryFactory
 * @extends EVASBaseFactory
 *
 * @classdesc The Cache Repository Class Factory.
 */
export default class CacheRepositoryFactory extends EVASBaseFactory {
	// #region Constructor
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Cache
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
	 * @subcategory Cache
	 *
	 * @memberof CacheRepositoryFactory
	 * @async
	 * @static
	 * @override
	 * @function
	 * @name createInstance
	 *
	 * @param {object} [configuration] - requested repository configuration
	 * @param {object} [iocContainer] - IoC Container providing DI Repositories
	 *
	 * @returns {Cache} - The cache repository instance.
	 */
	static async createInstances(configuration, iocContainer) {
		// Create or reuse the loaded instance under the factory lock.
		const repositoryKey = Buffer.from(
			safeJsonStringify(configuration ?? {})
		).toString('base64');

		await CacheRepositoryFactory.#mutex.runExclusive(async () => {
			if (!CacheRepositoryFactory.#cacheInstances.has(repositoryKey)) {
				const cacheInstance = new Cache(
					CacheRepositoryFactory['$disk_unc'],
					iocContainer,
					configuration
				);

				await cacheInstance.load();
				CacheRepositoryFactory.#cacheInstances.set(
					repositoryKey,
					cacheInstance
				);
			}
		});

		return CacheRepositoryFactory.#cacheInstances.get(repositoryKey)
			.interface;
	}

	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Cache
	 *
	 * @memberof CacheRepositoryFactory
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
	 * @description Clears the cached {Cache} instances
	 */
	static async destroyInstances(configuration) {
		// Unload and release cached instances under the factory lock.
		await CacheRepositoryFactory.#mutex.runExclusive(async () => {
			// Unload only the requested configuration when one is supplied.
			if (configuration) {
				const repositoryKey = Buffer.from(
					safeJsonStringify(configuration)
				).toString('base64');

				if (!CacheRepositoryFactory.#cacheInstances.has(repositoryKey))
					return;

				const cacheInstance =
					CacheRepositoryFactory.#cacheInstances.get(repositoryKey);
				await cacheInstance.unload();

				CacheRepositoryFactory.#cacheInstances.delete(repositoryKey);
				return;
			}

			// Otherwise, unload all configurations before clearing the cache.
			const destroyResolutions = [];
			CacheRepositoryFactory.#cacheInstances.forEach((cacheInstance) => {
				destroyResolutions.push(cacheInstance.unload());
			});

			await Promise.allSettled(destroyResolutions);
			CacheRepositoryFactory.#cacheInstances.clear();

			return;
		});
	}
	// #endregion

	// #region Getters
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Cache
	 *
	 * @memberof CacheRepositoryFactory
	 * @async
	 * @static
	 * @override
	 * @function
	 * @name RepositoryName
	 *
	 * @returns {string} - Name of this repository.
	 *
	 * @description
	 * Returns the name of this repository - Cache
	 */
	static get RepositoryName() {
		return 'Cache';
	}
	// #endregion

	// #region Private Static Members
	static #cacheInstances = new Map();
	static #mutex = new Mutex();
	// #endregion
}
