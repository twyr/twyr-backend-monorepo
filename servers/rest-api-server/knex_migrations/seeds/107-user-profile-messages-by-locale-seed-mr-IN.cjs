'use strict';

const insertUserProfileMessagesByLocale =
	async function insertUserProfileMessagesByLocale(knex) {
		const localeId = 'mr-IN';
		const now = knex.fn.now();

		const messages = [
			{
				message_id: 'USERS::PROFILE::MOBILE_CONTACT_TYPE_NOT_FOUND',
				message_text:
					'प्रोफाइल तयार करता आले नाही. कृपया थोड्या वेळाने पुन्हा प्रयत्न करा.'
			},
			{
				message_id: 'USERS::PROFILE::INSUFFICIENT_PERMISSIONS',
				message_text: 'तुम्हाला ही कृती करण्याची परवानगी नाही.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_OTP',
				message_text: 'तुमचा पडताळणी कोड तपासा आणि पुन्हा प्रयत्न करा.'
			},
			{
				message_id: 'USERS::PROFILE::USER_ALREADY_EXISTS',
				message_text: 'या मोबाइल क्रमांकासाठी आधीपासूनच प्रोफाइल आहे.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_CREATE_REQUEST',
				message_text:
					'अवैध प्रोफाइल तयार करण्याची विनंती: एक किंवा अधिक गुणधर्म अवैध आहेत.'
			},
			{
				message_id: 'USERS::PROFILE::INVALID_UPDATE_REQUEST',
				message_text:
					'अवैध प्रोफाइल अद्यतन विनंती: एक किंवा अधिक गुणधर्म अवैध आहेत.'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_CREATE_REQUEST',
				message_text:
					'अवैध संपर्क तयार करण्याची विनंती: एक किंवा अधिक गुणधर्म अवैध आहेत.'
			},
			{
				message_id: 'USERS::CONTACT::INVALID_UPDATE_REQUEST',
				message_text:
					'अवैध संपर्क अद्यतन विनंती: एक किंवा अधिक गुणधर्म अवैध आहेत.'
			},
			{
				message_id: 'USERS::CONTACT::CANNOT_DELETE_PRIMARY',
				message_text: 'प्राथमिक संपर्क हटवता येणार नाही.'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_CREATE_REQUEST',
				message_text:
					'अवैध लोकेल तयार करण्याची विनंती: एक किंवा अधिक गुणधर्म अवैध आहेत.'
			},
			{
				message_id: 'USERS::LOCALE::INVALID_UPDATE_REQUEST',
				message_text:
					'अवैध लोकेल अद्यतन विनंती: एक किंवा अधिक गुणधर्म अवैध आहेत.'
			},
			{
				message_id: 'USERS::LOCALE::CANNOT_DELETE_PRIMARY',
				message_text: 'प्राथमिक लोकेल हटवता येणार नाही.'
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
		'Processing 107-user-profile-messages-by-locale-seed-mr-IN.cjs'
	);
	await insertUserProfileMessagesByLocale(knex);
};
