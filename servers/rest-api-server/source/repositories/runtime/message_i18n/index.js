/**
 * Imports for this file
 *
 * @category REST API Server/Repositories/Runtime
 * @subcategory Message I18n
 *
 * @ignore
 */
import safeJsonStringify from 'safe-json-stringify';

import { Mutex } from 'async-mutex';

import { EVASBaseRepository } from '@twyr/framework-classes';
import { EVASBaseFactory } from '@twyr/framework-classes';

const DEFAULT_LOCALE = 'en-IN';
const REFRESH_WAIT_MS = 500;
const RELOAD_COOLDOWN_MS = 30_000;
const UNAVAILABLE_MESSAGE = 'This message is temporarily unavailable.';

/**
 * @category REST API Server/Repositories/Runtime
 * @subcategory Message I18n
 *
 * @class
 * @name MessageI18N
 * @extends EVASBaseRepository
 *
 * @param {string} [location] - __dirname for this file in CJS, basically
 * @param {object} [iocContainer] - IoC module providing DI repositories
 * @param {object} [configuration] - requested repository configuration
 *
 * @classdesc The MessageI18N Repository Class.
 */
class MessageI18N extends EVASBaseRepository {
	// #region Constructor
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Message I18n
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
	 * @subcategory Message I18n
	 *
	 * @memberof MessageI18N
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

		this.#catalog = await this.#buildCatalog();
	}

	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Message I18n
	 *
	 * @memberof MessageI18N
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
		// Unload the base repository and release the translation instance.
		await super.unload();
		this.#catalog = undefined;
	}
	// #endregion

	// #region Getters / Setters
	/**
	 * Exposes translation helpers and the enabled locale list.
	 *
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Message I18n
	 *
	 * @memberof MessageI18N
	 * @instance
	 * @readonly
	 * @member {object}
	 * @name interface
	 * @returns {object} Bound translation helpers and supported locales.
	 */
	get interface() {
		const repository = this;
		return {
			translate: this.#translate.bind(this),
			translateWithLocale: this.#translateWithLocale.bind(this),
			get supportedLocales() {
				return [...(repository.#catalog?.locales ?? [])];
			}
		};
	}
	// #endregion

	// #region Private Methods
	/**
	 * Build a complete, independent translator before replacing the live catalog.
	 *
	 * @returns {Promise<object>} A fully loaded catalog.
	 */
	async #buildCatalog() {
		const database = await this.iocContainer.resolve('SQLDatabase');
		const { rows } = await database.raw(
			'SELECT code FROM locale_master WHERE is_enabled = true;'
		);
		const locales = rows.map((row) => row.code);
		const fallbacks = new Map(locales.map((code) => [code, []]));
		const rules = await database('locale_fallback_master')
			.select('locale_code', 'fallback_locale_code', 'priority')
			.whereIn('locale_code', locales);
		for (const rule of rules.sort((a, b) => a.priority - b.priority)) {
			if (fallbacks.has(rule.fallback_locale_code)) {
				fallbacks
					.get(rule.locale_code)
					?.push(rule.fallback_locale_code);
			}
		}

		const messages = await database('system_message_by_locale')
			.select('message_id', 'locale_id', 'message_text')
			.whereIn('locale_id', locales);
		const catalog = new Map(
			locales.map((code) => [code, Object.create(null)])
		);
		for (const { message_id, locale_id, message_text } of messages) {
			if (
				typeof message_text !== 'string' ||
				!message_text.trim() ||
				message_text.trim() === message_id ||
				message_text.startsWith('EVASERVER::') ||
				message_text === 'I18N_REPOSITORY::TRANSLATION_ERROR'
			)
				continue;
			const entries = catalog.get(locale_id);
			if (entries) Reflect.set(entries, message_id, message_text);
		}

		if (
			this.#catalog &&
			![...catalog.values()].some(
				(entries) => Object.keys(entries).length
			)
		) {
			throw new Error('Empty replacement translation catalog');
		}

		// The module-level i18n.configure mutates a process-wide singleton.
		const { I18n } = await import('i18n');
		const translator = new I18n({
			staticCatalog: Object.fromEntries(catalog),
			defaultLocale: DEFAULT_LOCALE,
			objectNotation: false,
			updateFiles: false,
			syncFiles: false,
			autoReload: false,
			logDebugFn: () => {},
			logWarnFn: () => this.#warn('Translation library warning'),
			logErrorFn: () => this.#warn('Translation library error')
		});
		return { locales, fallbacks, catalog, translator };
	}

	/**
	 * Only render known entries. The library may otherwise synthesize missing keys.
	 *
	 * @param {string} key - Catalog identifier.
	 * @param {string} locale - Requested locale.
	 * @param {object} [variables] - Interpolation values.
	 * @returns {object|undefined} Message and locale when found.
	 */
	#lookup(key, locale, variables) {
		const snapshot = this.#catalog;
		if (!snapshot) return undefined;
		const candidates = new Set([
			locale,
			...(snapshot.fallbacks.get(locale) ?? []),
			DEFAULT_LOCALE
		]);
		for (const candidate of candidates) {
			const entries = snapshot.catalog.get(candidate);
			if (!entries || !Object.hasOwn(entries, key)) continue;
			try {
				const message = snapshot.translator.__(
					{ phrase: key, locale: candidate },
					variables
				);
				if (
					typeof message === 'string' &&
					message.trim() &&
					message !== key
				) {
					return { message, locale: candidate };
				}
			} catch {
				// A malformed template must not prevent trying the next locale.
				void this.#warn('Unable to render a translation');
			}
		}
		return undefined;
	}

	/**
	 * Coalesce concurrent misses and throttle retries, including failed reloads.
	 *
	 * @returns {Promise<void>} Resolves on completion or timeout.
	 */
	async #refresh() {
		if (this.#pendingRefresh) return this.#pendingRefresh;
		if (!this.#catalog || Date.now() < this.#nextRefresh) return;
		const previous = this.#catalog;
		// The database operation stays shared after the caller's deadline.
		let timer;
		const deadline = new Promise((resolve) => {
			timer = setTimeout(resolve, REFRESH_WAIT_MS);
		});
		const loading = this.#buildCatalog()
			.then((next) => {
				// An unload may have completed while the database was responding.
				if (this.#catalog === previous) this.#catalog = next;
			})
			.catch(() => {
				void this.#warn(
					'Translation refresh failed. Keeping the previous catalog.'
				);
			})
			.finally(() => {
				clearTimeout(timer);
				this.#nextRefresh = Date.now() + RELOAD_COOLDOWN_MS;
				this.#pendingRefresh = undefined;
			});
		this.#pendingRefresh = Promise.race([loading, deadline]);
		return this.#pendingRefresh;
	}

	/**
	 * Return the rendered message and its actual locale, or undefined on a miss.
	 *
	 * @param {string} key - Catalog identifier.
	 * @param {string} locale - Requested locale.
	 * @param {object} [variables] - Interpolation values.
	 * @returns {Promise<object|undefined>} Message and locale when found.
	 */
	async #translateWithLocale(key, locale, variables) {
		const match = this.#lookup(key, locale, variables);
		if (match) return match;
		await this.#refresh();
		return this.#lookup(key, locale, variables);
	}

	/**
	 * Preserve the string API used by session and notification callers.
	 *
	 * @param {string} key - Catalog identifier.
	 * @param {string} locale - Requested locale.
	 * @param {object} [variables] - Interpolation values.
	 * @returns {Promise<string>} Message or safe fallback.
	 */
	async #translate(key, locale, variables) {
		const result = await this.#translateWithLocale(key, locale, variables);
		return result?.message ?? UNAVAILABLE_MESSAGE;
	}

	async #warn(message) {
		try {
			const logger = await this.iocContainer.resolve('Logger');
			await logger.warn(message);
		} catch {
			// Diagnostics must not reject the request or an i18n callback.
			console.warn(message);
		}
	}
	// #endregion

	// #region Private Fields
	#catalog;
	#pendingRefresh;
	#nextRefresh = 0;
	// #endregion
}

/**
 * @category REST API Server/Repositories/Runtime
 * @subcategory Message I18n
 *
 * @class
 * @name MessageI18NRepositoryFactory
 * @extends EVASBaseFactory
 *
 * @classdesc The MessageI18N Repository Class Factory.
 */
export default class MessageI18NRepositoryFactory extends EVASBaseFactory {
	// #region Constructor
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Message I18n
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
	 * @subcategory Message I18n
	 *
	 * @memberof MessageI18NRepositoryFactory
	 * @async
	 * @static
	 * @override
	 * @function
	 * @name createInstance
	 *
	 * @param {object} [configuration] - requested repository configuration
	 * @param {object} [iocContainer] - IoC Container providing DI Repositories
	 *
	 * @returns {MessageI18N} - The MessageI18N repository instance.
	 */
	static async createInstances(configuration, iocContainer) {
		// Create or reuse the loaded instance under the factory lock.
		const repositoryKey = Buffer.from(
			safeJsonStringify(configuration ?? {})
		).toString('base64');

		await MessageI18NRepositoryFactory.#mutex.runExclusive(async () => {
			if (
				!MessageI18NRepositoryFactory.#messageI18NInstances.has(
					repositoryKey
				)
			) {
				const messageI18NInstance = new MessageI18N(
					MessageI18NRepositoryFactory['$disk_unc'],
					iocContainer,
					configuration
				);

				await messageI18NInstance.load();
				MessageI18NRepositoryFactory.#messageI18NInstances.set(
					repositoryKey,
					messageI18NInstance
				);
			}
		});

		return MessageI18NRepositoryFactory.#messageI18NInstances.get(
			repositoryKey
		).interface;
	}

	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Message I18n
	 *
	 * @memberof MessageI18NRepositoryFactory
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
	 * @description Clears the cached {MessageI18N} instances
	 */
	static async destroyInstances(configuration) {
		// Unload and release cached instances under the factory lock.
		await MessageI18NRepositoryFactory.#mutex.runExclusive(async () => {
			// Unload only the requested configuration when one is supplied.
			if (configuration) {
				const repositoryKey = Buffer.from(
					safeJsonStringify(configuration)
				).toString('base64');

				if (
					!MessageI18NRepositoryFactory.#messageI18NInstances.has(
						repositoryKey
					)
				)
					return;

				const messageI18NInstance =
					MessageI18NRepositoryFactory.#messageI18NInstances.get(
						repositoryKey
					);
				await messageI18NInstance.unload();

				MessageI18NRepositoryFactory.#messageI18NInstances.delete(
					repositoryKey
				);
				return;
			}

			// Otherwise, unload all configurations before clearing the cache.
			const destroyResolutions = [];
			MessageI18NRepositoryFactory.#messageI18NInstances.forEach(
				(sqlDatabaseInstance) => {
					destroyResolutions.push(sqlDatabaseInstance.unload());
				}
			);

			await Promise.allSettled(destroyResolutions);
			MessageI18NRepositoryFactory.#messageI18NInstances.clear();

			return;
		});
	}
	// #endregion

	// #region Getters
	/**
	 * @category REST API Server/Repositories/Runtime
	 * @subcategory Message I18n
	 *
	 * @memberof MessageI18NRepositoryFactory
	 * @async
	 * @static
	 * @override
	 * @function
	 * @name RepositoryName
	 *
	 * @returns {string} - Name of this repository.
	 *
	 * @description
	 * Returns the name of this repository - MessageI18N
	 */
	static get RepositoryName() {
		return 'MessageI18N';
	}
	// #endregion

	// #region Private Static Members
	static #messageI18NInstances = new Map();
	static #mutex = new Mutex();
	// #endregion
}
