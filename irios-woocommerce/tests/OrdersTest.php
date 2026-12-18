<?php

namespace Irios\WooCommerce\Tests;

use Brain\Monkey\Functions;
use Irios\WooCommerce\Consent;
use Irios\WooCommerce\Identity;
use Irios\WooCommerce\Orders;

/** Consent and, only with consent, the browser identifier saved on the order (purchase attribution). */
final class OrdersTest extends WordPressTestCase {

	private const UUID = '0F8FAD5B-D9CB-469F-A165-70867728950E';

	protected function setUp(): void {
		parent::setUp();
		$this->settings['js_domain'] = 'shop.irios.test';
		$this->settings['store_id']  = '42';
	}

	public function test_saves_nothing_until_irios_media_is_configured(): void {
		$this->given_consent();
		$this->settings['store_id']  = '';
		$_COOKIE[ Identity::COOKIE ] = 'fc:' . self::UUID;
		$order                       = new \WC_Order();

		Orders::capture( $order );

		$this->assertSame( array(), $order->meta );
		$this->assertSame( 0, $order->saves );
	}

	public function test_saves_the_browser_uid_with_consent(): void {
		$this->given_consent();
		$_COOKIE[ Identity::COOKIE ] = 'fc:' . self::UUID;
		$order                       = new \WC_Order();

		Orders::capture( $order );

		$this->assertSame( array( Orders::CONSENT_META => 'yes', Orders::META => strtolower( self::UUID ) ), $order->meta );
		$this->assertSame( 1, $order->saves );
		$this->assertTrue( Orders::consented( $order ) );
	}

	public function test_without_consent_saves_only_the_answer(): void {
		$this->given_no_consent();
		$_COOKIE[ Identity::COOKIE ] = 'fc:' . self::UUID;
		$order                       = new \WC_Order();

		Orders::capture( $order );

		$this->assertSame( array( Orders::CONSENT_META => 'no' ), $order->meta );
		$this->assertFalse( Orders::consented( $order ) );
	}

	public function test_with_consent_and_no_valid_cookie_saves_only_the_answer(): void {
		$this->given_consent();
		$order = new \WC_Order();
		Orders::capture( $order );
		$this->assertSame( array( Orders::CONSENT_META => 'yes' ), $order->meta );

		$_COOKIE[ Identity::COOKIE ] = 'fc:not-a-uuid';
		Orders::capture( $order );

		$this->assertSame( array( Orders::CONSENT_META => 'yes' ), $order->meta );
	}

	public function test_the_answer_at_checkout_becomes_the_registered_customers_last_answer(): void {
		$this->user_meta[7][ Consent::USER_META ] = 'no';
		$this->given_consent();
		$order              = new \WC_Order();
		$order->customer_id = 7;

		Orders::capture( $order );
		$this->assertSame( 'yes', $this->user_meta[7][ Consent::USER_META ] );
	}

	public function test_buying_without_consent_after_a_yes_withdraws_it_so_irios_media_erases_the_customer(): void {
		$wpdb = $this->given_revocations_table();
		$this->user_meta[7][ Consent::USER_META ] = 'yes';
		$this->given_no_consent();
		$order              = new \WC_Order();
		$order->customer_id = 7;

		Orders::capture( $order );

		$this->assertSame( 'no', $this->user_meta[7][ Consent::USER_META ] );
		$this->assertCount( 1, $wpdb->inserted );
		$row = $wpdb->inserted[0]['data'];
		$this->assertSame( 7, $row['user_id'] );
		$this->assertSame( '7', $row['crm'] );
		$this->assertNull( $row['browser_id'], 'without consent there is no browser ID' );
	}

	public function test_without_an_answer_of_their_own_a_last_paid_order_with_consent_counts_as_a_yes(): void {
		$wpdb     = $this->given_revocations_table();
		$previous = new \WC_Order();
		$previous->update_meta_data( Orders::CONSENT_META, 'yes' );
		$asked = array();
		Functions\when( 'wc_get_orders' )->alias(
			function ( array $args ) use ( &$asked, $previous ) {
				$asked = $args;
				return array( $previous );
			}
		);
		$this->given_no_consent();
		$order              = new \WC_Order();
		$order->id          = 12;
		$order->customer_id = 7;

		Orders::capture( $order );

		$this->assertSame( array( 12 ), $asked['exclude'], 'not the order being placed' );
		$this->assertSame( 7, $asked['customer_id'] );
		$this->assertCount( 1, $wpdb->inserted );
		$this->assertSame( 'no', $this->user_meta[7][ Consent::USER_META ] );
	}

	public function test_buying_without_consent_after_a_no_withdraws_nothing(): void {
		$wpdb = $this->given_revocations_table();
		Functions\when( 'wc_get_orders' )->justReturn( array() );
		$this->given_no_consent();
		$order              = new \WC_Order();
		$order->customer_id = 7;

		Orders::capture( $order ); // no answer and no earlier order
		$this->user_meta[7][ Consent::USER_META ] = 'no';
		Orders::capture( $order );

		$this->assertSame( array(), $wpdb->inserted );
		$this->assertSame( 'no', $this->user_meta[7][ Consent::USER_META ] );
	}

	public function test_a_guest_order_leaves_no_customer_answer(): void {
		$this->given_consent();

		Orders::capture( new \WC_Order() );

		$this->assertSame( array(), $this->user_meta );
	}

	public function test_orders_placed_before_the_consent_answer_count_as_without_consent(): void {
		$this->assertFalse( Orders::consented( new \WC_Order() ) );
	}

	public function test_ignores_anything_that_is_not_an_order(): void {
		$this->given_consent();
		$_COOKIE[ Identity::COOKIE ] = 'fc:' . self::UUID;

		Orders::capture( null );
		Orders::capture( 123 );

		$this->addToAssertionCount( 1 ); // no errors
	}

	private function given_revocations_table(): \WPDB_Fake {
		$wpdb            = new \WPDB_Fake();
		$GLOBALS['wpdb'] = $wpdb;
		Functions\when( 'wp_json_encode' )->alias( 'json_encode' );
		return $wpdb;
	}

	protected function tearDown(): void {
		unset( $GLOBALS['wpdb'] );
		parent::tearDown();
	}
}
