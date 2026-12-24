'use strict';

const insertUserProfileMessagesByLocale =
	async function insertUserProfileMessagesByLocale(knex) {
		const localeId = 'ml-IN';
		const now = knex.fn.now();

		const messages = [
			{
				message_id: 'USERS::PROFILE::MOBILE_CONTACT_TYPE_NOT_FOUND',
				message_text:
					'പ്രൊഫൈൽ സൃഷ്ടിക്കാനായില്ല. ദയവായി പിന്നീട് വീണ്ടും ശ്രമിക്കുക.'
			},
			{
				message_id: 'USERS::PROFILE::INSUFFICIENT_PERMISSIONS',
				message_text: 'ഈ പ്രവർത്തനം നടത്താൻ നിങ്ങൾക്ക് അനുമതിയില്ല.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_OTP',
				message_text: 'നിങ്ങളുടെ സ്ഥിരീകരണ കോഡ് പരിശോധിച്ച് വീണ്ടും ശ്രമിക്കുക.'
			},
			{
				message_id: 'USERS::PROFILE::USER_ALREADY_EXISTS',
				message_text: 'ഈ മൊബൈൽ നമ്പറിന് ഇതിനകം ഒരു പ്രൊഫൈൽ ഉണ്ട്.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_CREATE_REQUEST',
				message_text:
					'അസാധുവായ പ്രൊഫൈൽ സൃഷ്ടിക്കൽ അഭ്യർത്ഥന: ഒരു അല്ലെങ്കിൽ കൂടുതൽ ഗുണങ്ങൾ അസാധുവാണ്.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_UPDATE_REQUEST',
				message_text:
					'അസാധുവായ പ്രൊഫൈൽ പുതുക്കൽ അഭ്യർത്ഥന: ഒരു അല്ലെങ്കിൽ കൂടുതൽ ഗുണങ്ങൾ അസാധുവാണ്.'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_CREATE_REQUEST',
				message_text:
					'അസാധുവായ കോൺടാക്റ്റ് സൃഷ്ടിക്കൽ അഭ്യർത്ഥന: ഒരു അല്ലെങ്കിൽ കൂടുതൽ ഗുണങ്ങൾ അസാധുവാണ്.'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_UPDATE_REQUEST',
				message_text:
					'അസാധുവായ കോൺടാക്റ്റ് പുതുക്കൽ അഭ്യർത്ഥന: ഒരു അല്ലെങ്കിൽ കൂടുതൽ ഗുണങ്ങൾ അസാധുവാണ്.'
			},
			{
				message_id: 'USERS::CONTACT::CANNOT_DELETE_PRIMARY',
				message_text: 'പ്രാഥമിക കോൺടാക്റ്റ് ഇല്ലാതാക്കാൻ കഴിയില്ല.'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_CREATE_REQUEST',
				message_text:
					'അസാധുവായ ലോക്കേൽ സൃഷ്ടിക്കൽ അഭ്യർത്ഥന: ഒരു അല്ലെങ്കിൽ കൂടുതൽ ഗുണങ്ങൾ അസാധുവാണ്.'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_UPDATE_REQUEST',
				message_text:
					'അസാധുവായ ലോക്കേൽ പുതുക്കൽ അഭ്യർത്ഥന: ഒരു അല്ലെങ്കിൽ കൂടുതൽ ഗുണങ്ങൾ അസാധുവാണ്.'
			},
			{
				message_id: 'USERS::LOCALE::CANNOT_DELETE_PRIMARY',
				message_text: 'പ്രാഥമിക ലോക്കേൽ ഇല്ലാതാക്കാൻ കഴിയില്ല.'
			}
		];

		await knex('system_message_by_locale')
			.insert(
				messages.map((message) => ({
					message_id: message.message_id,
					locale_id: localeId,
					message_text: message.message_text,
					created_at: now,
					updated_at: now
				}))
			)
			.onConflict(['message_id', 'locale_id'])
			.ignore();
	};

exports.seed = async function (knex) {
	console.log(
		'Processing 107-user-profile-messages-by-locale-seed-ml-IN.cjs'
	);
	await insertUserProfileMessagesByLocale(knex);
};
