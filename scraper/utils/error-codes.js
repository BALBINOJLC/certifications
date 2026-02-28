const ErrorCodes = Object.freeze({
	UNSUPPORTED_DOCUMENT_TYPE: 'sii_scrapper_unsupported_document_type',
	SYSTEM_UNAVAILABLE: 'sii_scrapper_system_unavailable',
	UNKNOWN: 'sii_scrapper_unknown',
	COMPANY_NOT_FOUND: 'sii_scrapper_company_not_found',
	RECEIVER_NOT_FOUND: 'sii_scrapper_receiver_not_found',
	UNSUPPORTED_PAYMENT_METHOD: 'sii_scrapper_unsupported_payment_method',
	INVALID_SIGN_PASSWORD: 'sii_scrapper_invalid_sign_password',
	CREDIT_NOTE_RELATED_DOCUMENT_NOT_FOUND: 'sii_scrapper_credit_note_related_document_not_found',
	EBOLETA_LOGIN_FAILED: 'sii_scrapper_eboleta_login_failed',
	EBOLETA_NOT_AUTHORIZED: 'sii_scrapper_eboleta_not_authorized',
	EBOLETA_COMPANY_NOT_FOUND: 'sii_scrapper_eboleta_company_not_found',
	LOGIN_FAILED: 'sii_scrapper_login_failed',
	CERT_EXPIRED: 'sii_scrapper_cert_expired',
	CERT_LOGIN_DISABLED: 'sii_scrapper_cert_login_disabled',
	NO_ACTIVITY_VERIFICATION: 'sii_scrapper_no_activity_verification',
	THIRD_PARTY_NOT_FOUND: 'sii_scrapper_third_party_not_found',
	RECAPTCHA_REQUIRED: 'sii_scrapper_recaptcha_required',
	SII_ANNULATION_NOT_ALLOWED: 'sii_scrapper_annulation_not_allowed',
	INVALID_DOCUMENT_DATA: 'sii_scrapper_invalid_document_data',
})

module.exports = ErrorCodes

