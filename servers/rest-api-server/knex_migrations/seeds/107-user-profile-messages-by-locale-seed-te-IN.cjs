'use strict';

const insertUserProfileMessagesByLocale =
	async function insertUserProfileMessagesByLocale(knex) {
		const localeId = 'te-IN';
		const now = knex.fn.now();

		const messages = [
			{
				message_id: 'USERS::PROFILE::MOBILE_CONTACT_TYPE_NOT_FOUND',
				message_text:
					'ప్రొఫైల్‌ను సృష్టించలేకపోయాము. దయచేసి కొంత సమయం తర్వాత మళ్లీ ప్రయత్నించండి.'
			},
			{
				message_id: 'USERS::PROFILE::INSUFFICIENT_PERMISSIONS',
				message_text: 'ఈ చర్య చేయడానికి మీకు అనుమతి లేదు.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_OTP',
				message_text: 'మీ ధృవీకరణ కోడ్‌ను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.'
			},
			{
				message_id: 'USERS::PROFILE::USER_ALREADY_EXISTS',
				message_text: 'ఈ మొబైల్ నంబర్‌కు ఇప్పటికే ప్రొఫైల్ ఉంది.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_CREATE_REQUEST',
				message_text:
					'చెల్లని ప్రొఫైల్ సృష్టి అభ్యర్థన: ఒకటి లేదా అంతకంటే ఎక్కువ లక్షణాలు చెల్లవు.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_UPDATE_REQUEST',
				message_text:
					'చెల్లని ప్రొఫైల్ నవీకరణ అభ్యర్థన: ఒకటి లేదా అంతకంటే ఎక్కువ లక్షణాలు చెల్లవు.'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_CREATE_REQUEST',
				message_text:
					'చెల్లని సంప్రదింపు సృష్టి అభ్యర్థన: ఒకటి లేదా అంతకంటే ఎక్కువ లక్షణాలు చెల్లవు.'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_UPDATE_REQUEST',
				message_text:
					'చెల్లని సంప్రదింపు నవీకరణ అభ్యర్థన: ఒకటి లేదా అంతకంటే ఎక్కువ లక్షణాలు చెల్లవు.'
			},
			{
				message_id: 'USERS::CONTACT::CANNOT_DELETE_PRIMARY',
				message_text: 'ప్రాథమిక సంప్రదింపును తొలగించలేరు.'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_CREATE_REQUEST',
				message_text:
					'చెల్లని లోకేల్ సృష్టి అభ్యర్థన: ఒకటి లేదా అంతకంటే ఎక్కువ లక్షణాలు చెల్లవు.'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_UPDATE_REQUEST',
				message_text:
					'చెల్లని లోకేಲ್ నవీకరణ అభ్యర్థన: ఒకటి లేదా అంతకంటే ఎక్కువ లక్షణాలు చెల్లవు.'
			},
			{
				message_id: 'USERS::LOCALE::CANNOT_DELETE_PRIMARY',
				message_text: 'ప్రాథమిక లోకేల్‌ను తొలగించలేరు.'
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
		'Processing 107-user-profile-messages-by-locale-seed-te-IN.cjs'
	);
	await insertUserProfileMessagesByLocale(knex);
};
