<?php

namespace Irios\WooCommerce;

/**
 * At checkout, stores on the order whether there was IRIOS Media consent (`_irios_consent`: yes/no) and, only with
 * consent, the browser's IRIOS identifier (`irs1P` cookie, `_irios_uid`), so the sync service sends the purchase (only
 * with consent) and IRIOS Media can attribute it to its ads and events, even if the buyer is anonymous. Order meta is
 * WooCommerce's own extension mechanism (also with HPOS): no table is altered. The answer also becomes the registered
 * customer's last answer (Consent::remember); a "no" after a "yes" is a withdrawal (Revocations), so IRIOS Media
 * erases the customer.
 */
final class Orders {

	public const META         = '_irios_uid';
	public const CONSENT_META = '_irios_consent';

	public static function register(): void {
		add_action( 'woocommerce_checkout_order_created', array( self::class, 'capture' ) );                // classic checkout
		add_action( 'woocommerce_store_api_checkout_order_processed', array( self::class, 'capture' ) );    // block checkout
	}

	/** @param \WC_Order $order */
	public static function capture( $order ): void {
		if ( ! $order instanceof \WC_Order ) {
			return;
		}
		$settings = Settings::load();
		if ( ! $settings->is_configured() ) {
			return;
		}
		$granted     = Consent::granted( $settings );
		$customer_id = (int) $order->get_customer_id();
		$order->update_meta_data( self::CONSENT_META, $granted ? 'yes' : 'no' );
		if ( ! $granted && $customer_id > 0 && self::customer_consented( $customer_id, $order ) ) {
			// The customer was sent to IRIOS Media with their "yes": a "no" now asks IRIOS Media to erase them, as
			// withdrawing consent on the storefront does (RET-3). No browser ID: without consent there is none. It
			// also makes "no" their last answer
			Revocations::record( $customer_id, null );
		} else {
			// A registered customer's last answer is the one given here (Consent::USER_META): it decides whether they
			// are in the customers feed, whatever their earlier orders said
			Consent::remember( $customer_id, $granted );
		}
		$cookie = isset( $_COOKIE[ Identity::COOKIE ] ) ? sanitize_text_field( wp_unslash( $_COOKIE[ Identity::COOKIE ] ) ) : null;
		$uid    = $granted ? Identity::browser_uid( $cookie ) : null;
		if ( null !== $uid ) {
			$order->update_meta_data( self::META, $uid );
		}
		$order->save_meta_data();
	}

	/**
	 * Whether a registered customer counts as consenting before this order, by the customers feed's rule (Feed): their
	 * last answer is yes or, with none of their own, their most recent paid order (other than this one) was placed
	 * with consent.
	 */
	private static function customer_consented( int $customer_id, \WC_Order $order ): bool {
		$answer = Consent::last_answer( $customer_id );
		if ( '' !== $answer ) {
			return 'yes' === $answer;
		}
		if ( ! function_exists( 'wc_get_orders' ) ) {
			return false;
		}
		$orders = wc_get_orders(
			array(
				'customer_id' => $customer_id,
				'status'      => Feed::PAID,
				'exclude'     => array( (int) $order->get_id() ),
				'orderby'     => 'date',
				'order'       => 'DESC',
				'limit'       => 1,
			)
		);
		return is_array( $orders ) && isset( $orders[0] ) && $orders[0] instanceof \WC_Order && self::consented( $orders[0] );
	}

	/** Whether the order was placed with IRIOS Media consent (orders placed before 1.1.0 have no answer: no). */
	public static function consented( \WC_Order $order ): bool {
		return 'yes' === $order->get_meta( self::CONSENT_META );
	}
}
