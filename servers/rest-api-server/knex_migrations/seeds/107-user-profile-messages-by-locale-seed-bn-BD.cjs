'use strict';

const insertUserProfileMessagesByLocale =
	async function insertUserProfileMessagesByLocale(knex) {
		const localeId = 'bn-BD';
		const now = knex.fn.now();

		const messages = [
			{
				message_id: 'USERS::PROFILE::MOBILE_CONTACT_TYPE_NOT_FOUND',
				message_text:
					'প্রোফাইল তৈরি করা যায়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন।'
			},
			{
				message_id: 'USERS::PROFILE::INSUFFICIENT_PERMISSIONS',
				message_text: 'এই কাজটি করার অনুমতি আপনার নেই।'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_OTP',
				message_text: 'আপনার যাচাইকরণ কোডটি পরীক্ষা করে আবার চেষ্টা করুন।'
			},
			{
				message_id: 'USERS::PROFILE::USER_ALREADY_EXISTS',
				message_text: 'এই মোবাইল নম্বরে ইতিমধ্যে একটি প্রোফাইল রয়েছে।'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_CREATE_REQUEST',
				message_text:
					'অবৈধ প্রোফাইল তৈরির অনুরোধ: এক বা একাধিক বৈশিষ্ট্য অবৈধ।'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_UPDATE_REQUEST',
				message_text:
					'অবৈধ প্রোফাইল আপডেট অনুরোধ: এক বা একাধিক বৈশিষ্ট্য অবৈধ।'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_CREATE_REQUEST',
				message_text:
					'অবৈধ যোগাযোগ তৈরির অনুরোধ: এক বা একাধিক বৈশিষ্ট্য অবৈধ।'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_UPDATE_REQUEST',
				message_text:
					'অবৈধ যোগাযোগ আপডেট অনুরোধ: এক বা একাধিক বৈশিষ্ট্য অবৈধ।'
			},
			{
				message_id: 'USERS::CONTACT::CANNOT_DELETE_PRIMARY',
				message_text: 'প্রাথমিক যোগাযোগ মুছে ফেলা যাবে না।'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_CREATE_REQUEST',
				message_text:
					'অবৈধ লোকেল তৈরির অনুরোধ: এক বা একাধিক বৈশিষ্ট্য অবৈধ।'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_UPDATE_REQUEST',
				message_text:
					'অবৈধ লোকেল আপডেট অনুরোধ: এক বা একাধিক বৈশিষ্ট্য অবৈধ।'
			},
			{
				message_id: 'USERS::LOCALE::CANNOT_DELETE_PRIMARY',
				message_text: 'প্রাথমিক লোকেল মুছে ফেলা যাবে না।'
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
		'Processing 107-user-profile-messages-by-locale-seed-bn-BD.cjs'
	);
	await insertUserProfileMessagesByLocale(knex);
};
