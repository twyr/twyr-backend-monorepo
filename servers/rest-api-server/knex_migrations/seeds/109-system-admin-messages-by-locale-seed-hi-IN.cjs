'use strict';

const insertSystemAdminMessagesByLocale =
	async function insertSystemAdminMessagesByLocale(knex) {
		const localeId = 'hi-IN';
		const now = knex.fn.now();
		const messages = [
			{
				message_id: 'SYSTEM_ADMIN::SESSION_MANAGER::OTP_MESSAGE_SMS',
				message_text:
					'Twyr के लिए आपका ओटीपी {{otp}} है। यह {{expiryTime}} तक मान्य है।'
			},
			{
				message_id:
					'SYSTEM_ADMIN::SESSION_MANAGER::OTP_MESSAGE_RESPONSE',
				message_text: 'आपके पंजीकृत मोबाइल नंबर पर ओटीपी भेज दिया गया है।'
			},
			{
				message_id: 'SYSTEM_ADMIN::SESSION_MANAGER::LOGOUT_MESSAGE',
				message_text: 'सिस्टम एडमिन लॉग आउट हुआ: {{userName}}।'
			},
			{
				message_id:
					'SYSTEM_ADMIN::SESSION_MANAGER::EXISTING_ACTIVE_SESSION',
				message_text: 'सक्रिय सिस्टम एडमिन सत्र पहले से मौजूद है।'
			},
			{
				message_id: 'SYSTEM_ADMIN::SESSION_MANAGER::NO_ACTIVE_SESSION',
				message_text: 'कोई सक्रिय सिस्टम एडमिन सत्र नहीं है।'
			},
			{
				message_id:
					'SYSTEM_ADMIN::SESSION_MANAGER::AUTHORIZATION_FAILURE',
				message_text:
					'सक्रिय सिस्टम एडमिन सत्र को यह कार्य करने की अनुमति नहीं है।'
			},
			{
				message_id:
					'SYSTEM_ADMIN::SESSION_MANAGER::INVALID_OTP_REQUEST',
				message_text: 'अमान्य ओटीपी अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id:
					'SYSTEM_ADMIN::SESSION_MANAGER::INVALID_OTP_VALIDATION',
				message_text: 'अमान्य ओटीपी सत्यापन अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id:
					'SYSTEM_ADMIN::SESSION_MANAGER::INVALID_LOGIN_REQUEST',
				message_text: 'अमान्य लॉगिन अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id:
					'SYSTEM_ADMIN::PROFILE::MOBILE_CONTACT_TYPE_NOT_FOUND',
				message_text:
					'प्रोफ़ाइल नहीं बनाई जा सकी। कृपया कुछ देर बाद फिर कोशिश करें।'
			},
			{
				message_id: 'SYSTEM_ADMIN::PROFILE::INSUFFICIENT_PERMISSIONS',
				message_text: 'आपको यह कार्रवाई करने की अनुमति नहीं है।'
			},
			{
				message_id: 'SYSTEM_ADMIN::PROFILE::INVALID_OTP',
				message_text: 'अपना सत्यापन कोड जाँचें और फिर कोशिश करें।'
			},
			{
				message_id:
					'SYSTEM_ADMIN::PROFILE::SYSTEM_ADMIN_ALREADY_EXISTS',
				message_text: 'इस मोबाइल नंबर की प्रोफ़ाइल पहले से मौजूद है।'
			},
			{
				message_id: 'SYSTEM_ADMIN::PROFILE::INVALID_CREATE_REQUEST',
				message_text:
					'अमान्य प्रोफ़ाइल निर्माण अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'SYSTEM_ADMIN::PROFILE::INVALID_UPDATE_REQUEST',
				message_text:
					'अमान्य प्रोफ़ाइल अद्यतन अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'SYSTEM_ADMIN::CONTACT::INVALID_CREATE_REQUEST',
				message_text: 'अमान्य संपर्क निर्माण अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'SYSTEM_ADMIN::CONTACT::INVALID_UPDATE_REQUEST',
				message_text: 'अमान्य संपर्क अद्यतन अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'SYSTEM_ADMIN::CONTACT::CANNOT_DELETE_PRIMARY',
				message_text: 'प्राथमिक संपर्क को हटाया नहीं जा सकता।'
			},
			{
				message_id: 'SYSTEM_ADMIN::LOCALE::INVALID_CREATE_REQUEST',
				message_text: 'अमान्य लोकेल निर्माण अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'SYSTEM_ADMIN::LOCALE::INVALID_UPDATE_REQUEST',
				message_text: 'अमान्य लोकेल अद्यतन अनुरोध: एक या अधिक गुण अमान्य हैं।'
			},
			{
				message_id: 'SYSTEM_ADMIN::LOCALE::CANNOT_DELETE_PRIMARY',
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
		'Processing 109-system-admin-messages-by-locale-seed-hi-IN.cjs'
	);
	await insertSystemAdminMessagesByLocale(knex);
};
