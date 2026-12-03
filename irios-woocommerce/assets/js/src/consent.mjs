import { cfg, state } from './config.mjs';
import { readCookie } from './identity.mjs';
import { sensitiveAds } from './sensitive.mjs';

// ---- Consent ----------------------------------------------------------------------------------------------------

export function consentType() {
	if ( typeof window.wp_consent_type !== 'undefined' ) {
		return window.wp_consent_type;
	}
	return window.wp_fallback_consent_type;
}

/**
 * Without a banner that defines the consent type, the WP Consent API treats everything as consented; not here.
 */
export function hasConsent() {
	if ( cfg.consentMode === 'always' ) {
		return true;
	}
	if ( cfg.consentMode === 'external' || cfg.consentMode === 'google_consent_mode' ) {
		return readCookie( cfg.consentCookie ) === '1';
	}
	if ( cfg.consentMode === 'asesor_cookies' ) {
		return asesorConsent();
	}
	return !! consentType() && typeof window.wp_has_consent === 'function' && window.wp_has_consent( cfg.consentCategory );
}

/**
 * Identification for requesting and tracking ads. With consent, uids and session; without it, contextual ads
 * (based on the search or page): consent.gdpr = false and the Irios script neither reads nor stores cookies or IDs.
 * pageType: the IRIOS page type the ads are for; on a sensitive page or search (sensitive.mjs) they are contextual too.
 */
export function adUser( pageType ) {
	return hasConsent() && ! sensitiveAds( pageType )
		? { uids: state.uids, sessionId: state.sessionId, consent: { gdpr: true } }
		: { consent: { gdpr: false } };
}

/**
 * External mode: stores the answer of the store's consent platform in the irios_consent cookie, which the store reads
 * too (Consent::COOKIE). False when the store does not use that mode: the call is ignored.
 */
export function storeConsent( granted ) {
	if ( cfg.consentMode !== 'external' ) {
		return false;
	}
	var secure = window.location.protocol === 'https:' ? '; Secure' : '';
	document.cookie = cfg.consentCookie + '=' + ( granted ? '1' : '0' ) + '; Max-Age=31536000; path=/; SameSite=Lax' + secure;
	return true;
}

/**
 * Calls made before this script loaded, kept by the small window.IriosWoo the <head> defines (Assets::early_context):
 * [[name, args]]. Only that object's own queue counts.
 */
export function earlyCalls() {
	var early = window.IriosWoo;
	return early && early._queued === true && Array.isArray( early._queue ) ? early._queue.slice() : [];
}

/** "Asesor de Cookies RGPD" banner: decision stored in the JSON cookie `cdp_cookie_consent` (or the one it configures). */
export function asesorConsent() {
	var name = ( window.cdpCookiesConfig && window.cdpCookiesConfig.cookieName ) || cfg.asesorCookie;
	var raw = readCookie( name );
	if ( ! raw ) {
		return false;
	}
	try {
		return JSON.parse( raw )[ cfg.consentCategory ] === true;
	} catch ( e ) {
		return false;
	}
}

