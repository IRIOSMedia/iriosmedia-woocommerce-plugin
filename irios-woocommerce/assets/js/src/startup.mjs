import { cfg, isConfigured, state } from './config.mjs';
import { asesorConsent, hasConsent, storeConsent } from './consent.mjs';
import { applyConsentMode } from './gcm.mjs';
import { readCookie } from './identity.mjs';
import { early } from './events-api.mjs';
import { renderAds, start, stop } from './tracker.mjs';
// Only for what it hooks on load: the listeners that watch the theme's search box
import './live-search.mjs';

/**
 * What runs when the page loads and when consent changes. Without the IRIOS Media domain and the store the plugin
 * does nothing at all, so the store is exactly as it would be without it.
 */
if ( ! isConfigured() ) {
	// Nothing is hooked: no listeners, no ads, no requests
} else {


// ---- Startup and consent changes ----------------------------------------------------------------------------------

// The banner may define the consent type after this script loads.
document.addEventListener( 'wp_consent_type_defined', start );

// Asesor de Cookies fires no events: poll its cookie to start on accept and stop on withdrawal.
if ( cfg.consentMode === 'asesor_cookies' ) {
	var lastConsent = asesorConsent();
	window.setInterval( function () {
		var current = asesorConsent();
		if ( current === lastConsent ) {
			return;
		}
		lastConsent = current;
		if ( current ) {
			start();
		} else {
			stop();
		}
	}, 1000 );
}

// Google Consent Mode: the banner's consent commands are read every second (Google's own scripts wrap dataLayer.push
// too); a change of the stored answer starts or stops everything, also when another tab of the same browser stored it
if ( cfg.consentMode === 'google_consent_mode' ) {
	var seenConsent;
	window.setInterval( function () {
		var changed = applyConsentMode();
		var stored = readCookie( cfg.consentCookie );
		var elsewhere = seenConsent !== undefined && stored !== seenConsent;
		seenConsent = stored;
		if ( changed || elsewhere ) {
			if ( hasConsent() ) {
				start();
			} else {
				stop();
			}
		}
	}, 1000 );
}

document.addEventListener( 'wp_listen_for_consent_change', function ( e ) {
	var changes = e.detail || {};
	if ( changes[ cfg.consentCategory ] === 'allow' ) {
		start();
	} else if ( changes[ cfg.consentCategory ] === 'deny' ) {
		stop();
	}
} );

// A consent platform that answered before this script loaded: its last answer counts, and the context the <head>
// asked for (with the answer from before) is not used
var answeredEarly = false;
try {
	answeredEarly = applyConsentMode();
} catch ( e ) {
	// never break the store
}
early.forEach( function ( call ) {
	if ( call && call[ 0 ] === 'setConsent' ) {
		answeredEarly = storeConsent( !! ( call[ 1 ] && call[ 1 ][ 0 ] ) ) || answeredEarly;
	}
} );

if ( hasConsent() ) {
	// The consent was already known in the <head>, which asked the store for the context then (Assets::early_context)
	state.earlyContext = answeredEarly ? null : window.__iriosWooContext || null;
	start();
} else {
	// Without consent, contextual ads only: no tracker, no events, no identifiers
	renderAds();
}

// The events sent before this script loaded, as if sent now (without consent they are dropped)
early.forEach( function ( call ) {
	if ( call && call[ 0 ] === 'track' ) {
		try {
			window.IriosWoo.track.apply( null, call[ 1 ] || [] );
		} catch ( e ) {
			// never break the store
		}
	}
} );
}
