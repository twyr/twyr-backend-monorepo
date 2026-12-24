'use strict';

const insertUserProfileMessagesByLocale =
	async function insertUserProfileMessagesByLocale(knex) {
		const localeId = 'hi-IN';
		const now = knex.fn.now();

		const messages = [
			{
				message_id: 'USERS::PROFILE::MOBILE_CONTACT_TYPE_NOT_FOUND',
				message_text:
					'प्रोफ़ाइल नहीं बनाई जा सकी। कृपया कुछ देर बाद फिर कोशिश करें।'
			},
			{
				message_id: 'USERS::PROFILE::INSUFFICIENT_PERMISSIONS',
				message_text: 'आपको यह कार्रवाई करने की अनुमति नहीं है।'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_OTP',
				message_text: 'अपना सत्यापन कोड जाँचें और फिर कोशिश करें।'
			},
			{
				message_id: 'USERS::PROFILE::USER_ALREADY_EXISTS',
				message_text: 'इस मोबाइल नंबर की प्रोफ़ाइल पहले से मौजूद है।'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_CREATE_REQUEST',
				message_text:
					'अमान्य प्रोफ़ाइल निर्माण अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_UPDATE_REQUEST',
				message_text:
					'अमान्य प्रोफ़ाइल अद्यतन अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_CREATE_REQUEST',
				message_text: 'अमान्य संपर्क निर्माण अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_UPDATE_REQUEST',
				message_text: 'अमान्य संपर्क अद्यतन अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'USERS::CONTACT::CANNOT_DELETE_PRIMARY',
				message_text: 'प्राथमिक संपर्क को हटाया नहीं जा सकता।'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_CREATE_REQUEST',
				message_text: 'अमान्य लोकेल निर्माण अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_UPDATE_REQUEST',
				message_text: 'अमान्य लोकेल अद्यतन अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'USERS::LOCALE::CANNOT_DELETE_PRIMARY',
				message_text: 'प्राथमिक लोकेल को हटाया नहीं जा सकता।'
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
		'Processing 107-user-profile-messages-by-locale-seed-hi-IN.cjs'
	);
	await insertUserProfileMessagesByLocale(knex);
};
