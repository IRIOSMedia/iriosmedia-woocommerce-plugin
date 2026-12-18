import { cfg } from './config.mjs';
import { readCookie } from './identity.mjs';

// ---- Google Consent Mode v2 ---------------------------------------------------------------------------------------
//
// For the "Google Consent Mode v2" consent mode: the store's cookie banner sets Google Consent Mode (gtag('consent',
// 'default' | 'update', {...}), kept in window.dataLayer) and the plugin reads it. Yes = ad_storage granted and neither
// ad_user_data nor ad_personalization denied (when the banner does not set those two, ad_storage decides). Only an
// "update" (the shopper's answer) changes a stored answer: many banners set "denied" as the default on every page
// before they apply the answer they kept, and that is not the shopper saying no. The answer is kept in the
// irios_consent cookie, as with an external consent platform, which the store reads too.

export var gcm = { layer: null, read: 0, defaults: {}, updates: {}, updated: false };

var SIGNALS = [ 'ad_storage', 'ad_user_data', 'ad_personalization' ];

/** A consent command of dataLayer (gtag pushes its arguments object; some banners push an array): [type, params]. */
function consentCommand( entry ) {
	if ( ! entry || typeof entry !== 'object' || entry[ 0 ] !== 'consent' ) {
		return null;
	}
	var type = entry[ 1 ];
	var params = entry[ 2 ];
	return ( type === 'default' || type === 'update' ) && params && typeof params === 'object' ? [ type, params ] : null;
}

/**
 * Reads the consent commands added to dataLayer since the last time; true if there was any. A default for some
 * regions only counts as if it were for everyone when it denies: the most restrictive reading.
 */
export function readConsentMode() {
	var layer = window.dataLayer;
	if ( ! Array.isArray( layer ) ) {
		return false;
	}
	if ( layer !== gcm.layer ) {
		gcm.layer = layer; // a new dataLayer (a script replaced it): read from its start
		gcm.read = 0;
	}
	var read = false;
	for ( ; gcm.read < layer.length; gcm.read++ ) {
		var command = consentCommand( layer[ gcm.read ] );
		if ( ! command ) {
			continue;
		}
		read = true;
		SIGNALS.forEach( function ( signal ) {
			var value = command[ 1 ][ signal ];
			if ( value !== 'granted' && value !== 'denied' ) {
				return;
			}
			if ( command[ 0 ] === 'update' ) {
				gcm.updates[ signal ] = value;
				gcm.updated = true;
			} else if ( gcm.defaults[ signal ] !== 'denied' ) {
				gcm.defaults[ signal ] = value;
			}
		} );
	}
	return read;
}

/** The answer of Google Consent Mode: true, false, or null while there is none. */
export function consentModeAnswer() {
	var merged = {};
	SIGNALS.forEach( function ( signal ) {
		merged[ signal ] = gcm.updates[ signal ] || gcm.defaults[ signal ];
	} );
	if ( ! merged.ad_storage ) {
		return null;
	}
	return merged.ad_storage === 'granted' && merged.ad_user_data !== 'denied' && merged.ad_personalization !== 'denied';
}

/**
 * Applies what Google Consent Mode says, only when there are new consent commands: the shopper's answer (an update)
 * always; a default only when it grants and there is no stored answer yet (a store whose default grants, outside the
 * EU). A default that denies is not an answer. Returns whether the stored answer changed.
 *
 * Only new commands: an answer this page already applied is never stored again. Another tab of the same browser may
 * have stored a newer one since (the cookie is shared), and storing this page's old answer over it would make the two
 * tabs undo each other forever, each time giving and withdrawing consent (and asking IRIOS Media to erase the
 * shopper).
 */
export function applyConsentMode() {
	if ( cfg.consentMode !== 'google_consent_mode' || ! readConsentMode() ) {
		return false;
	}
	var answer = consentModeAnswer();
	var stored = readCookie( cfg.consentCookie );
	if ( answer === null || ( ! gcm.updated && ( answer === false || stored === '1' || stored === '0' ) ) ) {
		return false;
	}
	var value = answer ? '1' : '0';
	if ( stored === value ) {
		return false;
	}
	var secure = window.location.protocol === 'https:' ? '; Secure' : '';
	document.cookie = cfg.consentCookie + '=' + value + '; Max-Age=31536000; path=/; SameSite=Lax' + secure;
	return true;
}
