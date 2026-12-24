'use strict';

const insertUserProfileMessagesByLocale =
	async function insertUserProfileMessagesByLocale(knex) {
		const localeId = 'gu-IN';
		const now = knex.fn.now();

		const messages = [
			{
				message_id: 'USERS::PROFILE::MOBILE_CONTACT_TYPE_NOT_FOUND',
				message_text:
					'પ્રોફાઇલ બનાવી શકાઈ નથી. કૃપા કરીને થોડી વાર પછી ફરી પ્રયાસ કરો.'
			},
			{
				message_id: 'USERS::PROFILE::INSUFFICIENT_PERMISSIONS',
				message_text: 'તમને આ ક્રિયા કરવાની પરવાનગી નથી.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_OTP',
				message_text: 'તમારો ચકાસણી કોડ તપાસો અને ફરી પ્રયાસ કરો.'
			},
			{
				message_id: 'USERS::PROFILE::USER_ALREADY_EXISTS',
				message_text: 'આ મોબાઇલ નંબર માટે પ્રોફાઇલ પહેલેથી જ છે.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_CREATE_REQUEST',
				message_text:
					'અમાન્ય પ્રોફાઇલ બનાવવાની વિનંતી: એક અથવા વધુ ગુણધર્મો અમાન્ય છે.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_UPDATE_REQUEST',
				message_text:
					'અમાન્ય પ્રોફાઇલ અપડેટ વિનંતી: એક અથવા વધુ ગુણધર્મો અમાન્ય છે.'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_CREATE_REQUEST',
				message_text:
					'અમાન્ય સંપર્ક બનાવવાની વિનંતી: એક અથવા વધુ ગુણધર્મો અમાન્ય છે.'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_UPDATE_REQUEST',
				message_text:
					'અમાન્ય સંપર્ક અપડેટ વિનંતી: એક અથવા વધુ ગુણધર્મો અમાન્ય છે.'
			},
			{
				message_id: 'USERS::CONTACT::CANNOT_DELETE_PRIMARY',
				message_text: 'પ્રાથમિક સંપર્ક ભૂંસી શકાશે નહીં.'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_CREATE_REQUEST',
				message_text:
					'અમાન્ય લોકેલ બનાવવાની વિનંતી: એક અથવા વધુ ગુણધર્મો અમાન્ય છે.'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_UPDATE_REQUEST',
				message_text:
					'અમાન્ય લોકેલ અપડેટ વિનંતી: એક અથવા વધુ ગુણધર્મો અમાન્ય છે.'
			},
			{
				message_id: 'USERS::LOCALE::CANNOT_DELETE_PRIMARY',
				message_text: 'પ્રાથમિક લોકેલ ભૂંસી શકાશે નહીં.'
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
		'Processing 107-user-profile-messages-by-locale-seed-gu-IN.cjs'
	);
	await insertUserProfileMessagesByLocale(knex);
};
