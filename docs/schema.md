# AgriBook v2 Database Schema

Generated from Mongoose models in `server/src/db/models/`. Every collection uses `created_at` and `updated_at` timestamps. All money fields store integer paise (`*_paise`).

## 1. `farms`

**Purpose:** Farm tenant root entity and operational settings.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `name` | String | required |
| `slug` | String | - |
| `owner_user_id` | ObjectId | ref: User; indexed; default: null |
| `village` | String | default: "" |
| `taluka` | String | default: "" |
| `district` | String | default: "" |
| `state` | String | default: "" |
| `area_unit` | String | enum: [guntha, acre, hectare]; default: "guntha" |
| `language` | String | enum: [mr, hi, en]; default: "en" |
| `plan` | String | default: "free" |
| `is_active` | Boolean | default: true |
| `settings` | Embedded | day_hours, overtime_multiplier, labour_advance_limit_paise, transport_as_deduction, worker_self_mark (default false), mandi_transport_paise_per_qtl_km (default 300), road_distance_factor (default 1.3), orchard_year_start_month (default 4), expense_approval_threshold_paise (default 1000000) |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"owner_user_id":1}` ({"background":true})
- `{"slug":1}` ({"unique":true,"partialFilterExpression":{"slug":{"$type":"string"}},"background":true})

## 2. `users`

**Purpose:** Platform and farm users across owner, partner, worker, manager, and superadmin roles.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | ref: Farm; indexed; default: null |
| `name` | String | required |
| `phone` | String | required |
| `role` | String | required; enum: [superadmin, owner, partner, worker, manager] |
| `pin_hash` | String | default: "" |
| `password_hash` | String | default: "" |
| `refresh_token_hash` | String | default: "" |
| `invite_code_hash` | String | One-time partner invite code hash; default: "" |
| `invite_expires_at` | Date | Invite code expiration; default: null |
| `invite_used_at` | Date | Timestamp when invite code was redeemed; default: null |
| `birth_year` | Number | Optional 4-digit birth year excluded by weak-PIN check; default: null |
| `otp_hash` | String | default: "" |
| `otp_expires_at` | Date | default: null |
| `otp_sent_count` | Number | default: 0 |
| `otp_window_start` | Date | default: null |
| `language` | String | enum: [mr, hi, en]; default: "en" |
| `use_english_numerals` | Boolean | Prefer Latin digits (0-9) even in mr/hi locales; default: false |
| `village` | String | default: "" |
| `wage_type` | String | enum: [daily, hourly, piece]; default: "daily" |
| `daily_rate_paise` | Number | default: 0 |
| `hourly_rate_paise` | Number | default: 0 |
| `piece_rate_paise` | Number | default: 0 |
| `joining_date` | Date | default: null |
| `is_active` | Boolean | default: true |
| `must_change_pin` | Boolean | default: false |
| `push_reminders_enabled` | Boolean | default: true |
| `push_consecutive_ignored` | Number | default: 0; stops daily reminders at >= 3 |
| `push_last_reminder_date` | String | IST YYYY-MM-DD of last daily reminder push; default: "" |
| `push_last_interaction_at` | Date | default: null |
| `last_login_at` | Date | default: null |
| `created_by` | ObjectId | ref: User; default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"farm_id":1,"phone":1}` ({"unique":true,"background":true})

## 3. `plots`

**Purpose:** Physical land parcels belonging to a farm.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `name` | String | required |
| `survey_no` | String | default: "" |
| `area` | Number | default: 0 |
| `area_unit` | String | enum: [guntha, acre, hectare]; default: "guntha" |
| `village` | String | default: "" |
| `soil_type` | String | default: "" |
| `ownership` | String | enum: [owned, leased, sharecrop]; default: "owned" |
| `lease_rent_paise` | Number | default: 0 |
| `lat` | Number | default: null |
| `lng` | Number | default: null |
| `notes` | String | default: "" |
| `damage_description` | String | default: ""; free-text crop damage note for insurance claims |
| `client_uuid` | String | optional; partial unique per `(farm_id, client_uuid)` |
| `is_active` | Boolean | default: true |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})

## 4. `crops`

**Purpose:** Global crop master catalog shared across all farms.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `name` | String | required; unique |
| `names` | Embedded | Multilingual `{ en, mr, hi }` display names map; default: `{ en: "", mr: "", hi: "" }` |
| `default_mode` | String | enum: [batch, orchard]; default: "batch" |
| `sale_unit` | String | enum: [kg, quintal, dozen, tonne]; default: "kg" |
| `is_perennial` | Boolean | default: false |
| `typical_days` | Number | default: 90 |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"name":1}` ({"unique":true,"background":true})

## 5. `crop_cycles`

**Purpose:** Accounting unit for a crop season or perennial orchard on a plot.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `plot_id` | ObjectId | required; ref: Plot |
| `crop_id` | ObjectId | ref: Crop; default: null |
| `crop_name` | String | required |
| `variety` | String | default: "" |
| `mode` | String | enum: [batch, orchard]; default: "batch" |
| `season_label` | String | default: "" |
| `planting_date` | Date | required |
| `expected_harvest_date` | Date | default: null |
| `end_date` | Date | default: null |
| `area` | Number | default: 0 |
| `status` | String | enum: [planned, active, harvested, settled]; default: "active" |
| `has_partnership` | Boolean | default: false |
| `notes` | String | default: "" |
| `damage_description` | String | default: ""; free-text crop damage note for insurance claims |
| `client_uuid` | String | optional; partial unique per `(farm_id, client_uuid)` |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})

## 6. `partnerships`

**Purpose:** Optional partner agreement attached to a crop cycle.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `cycle_id` | ObjectId | required; ref: CropCycle |
| `partner_user_id` | ObjectId | required; ref: User |
| `partner_name` | String | required |
| `revenue_share_pct` | Number | required |
| `start_date` | Date | required |
| `end_date` | Date | default: null |
| `status` | String | enum: [draft, active, closed]; default: "active" |
| `approval_required` | Boolean | default: true |
| `settled_at` | Date | default: null |
| `settled_paise` | Number | default: 0 |
| `settlement_note` | String | default: "" |
| `balance_paise` | Number | default: 0 |
| `settlement_status` | String | enum: ["", pending, attested, disputed]; default: "" |
| `settlement_proposed_at` | Date | default: null |
| `settlement_dispute_deadline_at` | Date | default: null |
| `settlement_expired_notified_at` | Date | default: null |
| `settlement_dispute_reason` | String | default: "" |
| `settlement_disputed_at` | Date | default: null |
| `settlement_disputed_by` | ObjectId | ref: User; default: null |
| `owner_attested_at` | Date | default: null |
| `owner_attested_by` | ObjectId | ref: User; default: null |
| `owner_attested_method` | String | default: "" |
| `partner_attested_at` | Date | default: null |
| `partner_attested_by` | ObjectId | ref: User; default: null |
| `partner_attested_method` | String | default: "" |
| `opening_balance_set` | Boolean | default: false |
| `opening_balance_paise` | Number | default: 0 |
| `opening_balance_note` | String | default: "" |
| `opening_balance_date` | Date | default: null |
| `settlements` | Array | Embedded partial/final settlement history (`amount_paise`, `mode`, `settled_at`, `note`, `recorded_by`, `balance_before_paise`, `balance_after_paise`, `settlement_status`, `owner_attested_at`, `partner_attested_at`) |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"cycle_id":1,"partner_user_id":1}` ({"unique":true,"background":true})

## 7. `split_rules`

**Purpose:** Effective-dated cost sharing rules per partnership and expense category.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `partnership_id` | ObjectId | required; ref: Partnership |
| `category_id` | ObjectId | required; ref: ExpenseCategory |
| `bearer` | String | required; enum: [both, farmer, partner] |
| `farmer_pct` | Number | required |
| `partner_pct` | Number | required |
| `effective_from` | Date | required |
| `effective_to` | Date | default: null |
| `version` | Number | default: 1; min: 1 |
| `previous_rule_id` | ObjectId | ref: SplitRule; default: null |
| `reason` | String | default: "" |
| `created_by` | ObjectId | ref: User; default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"partnership_id":1,"category_id":1,"effective_from":1}` ({"background":true})

## 8. `expense_categories`

**Purpose:** Global template and farm-level expense categories with default split rules.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | ref: Farm; indexed; default: null |
| `name` | String | required |
| `names` | Embedded | Multilingual `{ en, mr, hi }` display names map; default: `{ en: "", mr: "", hi: "" }` |
| `group` | String | required; enum: [seeds, nutrition, protection, labour, machinery, irrigation, transport, packaging, selling, land, other] |
| `default_bearer` | String | enum: [both, farmer, partner]; default: "both" |
| `default_farmer_pct` | Number | default: 50 |
| `default_partner_pct` | Number | default: 50 |
| `is_labour` | Boolean | default: false |
| `is_establishment` | Boolean | default: false |
| `is_active` | Boolean | default: true |
| `sort_order` | Number | default: 0 |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"farm_id":1,"name":1}` ({"unique":true,"background":true})

## 9. `expenses`

**Purpose:** Cycle expenses recording who paid and linking to split allocations.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `cycle_id` | ObjectId | required; ref: CropCycle |
| `plot_id` | ObjectId | ref: Plot; default: null |
| `category_id` | ObjectId | required; ref: ExpenseCategory |
| `description` | String | default: "" |
| `amount_paise` | Number | required |
| `quantity` | Number | default: 0 |
| `unit` | String | default: "" |
| `rate_paise` | Number | default: 0 |
| `vendor_name` | String | default: "" |
| `paid_by_user_id` | ObjectId | required; ref: User |
| `paid_from` | String | enum: [cash, bank, upi, credit]; default: "cash" |
| `payment_ref` | String | default: "" |
| `bill_no` | String | default: "" |
| `bill_photo_url` | String | default: "" |
| `bill_photo_key` | String | default: "" |
| `expense_date` | Date | required |
| `crop_year` | Number | optional; computed from `expense_date` and farm `orchard_year_start_month` |
| `is_labour` | Boolean | default: false |
| `attendance_ids` | Array | - |
| `source` | String | enum: [manual, attendance, import]; default: "manual" |
| `replaces_expense_id` | ObjectId | ref: Expense; default: null |
| `applied_split_rule_id` | ObjectId | ref: SplitRule; default: null |
| `applied_split_rule_version` | Number | default: 0 |
| `applied_split_mode` | String | enum: [standard, area, farmer_only]; default: "standard" |
| `applied_split_label` | String | default: "" |
| `shared_batch_id` | String | default: "" |
| `client_uuid` | String | - |
| `created_by` | ObjectId | ref: User; default: null |
| `status` | String | enum: [draft, pending, posted, reversed, void]; default: "posted" |
| `requires_second_confirmation` | Boolean | default: false |
| `pending_confirmer_role` | String | enum: ["", owner, partner]; default: "" |
| `second_confirmed_by` | ObjectId | ref: User; default: null |
| `second_confirmed_at` | Date | default: null |
| `rejected_reason` | String | default: "" |
| `is_reversal` | Boolean | default: false |
| `reversal_of` | ObjectId | ref: Expense; default: null |
| `reversed_by_id` | ObjectId | ref: Expense; default: null |
| `reversed_at` | Date | default: null |
| `reversal_reason` | String | default: "" |
| `void_reason` | String | default: "" |
| `voided_by` | ObjectId | ref: User; default: null |
| `voided_at` | Date | default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"farm_id":1,"cycle_id":1,"crop_year":1}` ({"background":true})
- `{"cycle_id":1,"crop_year":1}` ({"background":true})
- `{"farm_id":1,"client_uuid":1}` ({"unique":true,"partialFilterExpression":{"client_uuid":{"$type":"string"}},"background":true})

## 10. `expense_allocations`

**Purpose:** Immutable farmer and partner split shares computed for an expense.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `expense_id` | ObjectId | required; ref: Expense; indexed |
| `party_type` | String | required; enum: [farmer, partner] |
| `party_user_id` | ObjectId | required; ref: User |
| `share_pct` | Number | required |
| `amount_paise` | Number | required (negative on reversal mirror allocations) |
| `rule_snapshot` | Embedded | required (`rule_id`, `version`, `farmer_pct`, `partner_pct`, `effective_from`) |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"expense_id":1}` ({"background":true})

## 11. `partner_ledger`

**Purpose:** Double-entry settlement ledger for a partnership.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `partnership_id` | ObjectId | required; ref: Partnership; indexed |
| `entry_date` | Date | required |
| `type` | String | required; enum: [expense_paid, expense_share, revenue_share, revenue_received, cash_advance, cash_received, capital_in, opening_balance, settlement, adjustment] |
| `ref_type` | String | default: "" |
| `ref_id` | ObjectId | default: null |
| `debit_paise` | Number | default: 0 |
| `credit_paise` | Number | default: 0 |
| `narration` | String | default: "" |
| `created_by` | ObjectId | ref: User; default: null |
| `is_reversal` | Boolean | default: false |
| `reversal_of` | ObjectId | ref: PartnerLedger; default: null |
| `status` | String | enum: [draft, posted, void]; default: "posted" |
| `void_reason` | String | default: "" |
| `voided_by` | ObjectId | ref: User; default: null |
| `voided_at` | Date | default: null |
| `prev_hash` | String | SHA-256 hex digest of preceding ledger entry or genesis; default: "" |
| `record_hash` | String | SHA-256 hex digest over canonical entry fields + prev_hash; default: "" |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"partnership_id":1}` ({"background":true})
- `{"partnership_id":1,"created_at":1,"_id":1}` ({"background":true})

## 12. `attendance`

**Purpose:** Daily worker attendance and wage calculation rows per cycle.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `worker_id` | ObjectId | required; ref: User |
| `cycle_id` | ObjectId | required; ref: CropCycle |
| `plot_id` | ObjectId | ref: Plot; default: null |
| `work_date` | Date | required |
| `work_type` | String | default: "" |
| `employer_type` | String | enum: [farmer, partner]; default: "farmer" |
| `employer_user_id` | ObjectId | ref: User; default: null |
| `day_fraction` | Number | enum: [1, 0.5, 0.25]; default: 1 |
| `start_time` | String | default: "" |
| `end_time` | String | default: "" |
| `break_minutes` | Number | default: 0 |
| `hours_worked` | Number | default: 0 |
| `wage_type` | String | enum: [daily, hourly, piece]; default: "daily" |
| `rate_paise` | Number | default: 0 |
| `pieces` | Number | default: 0 |
| `wage_paise` | Number | default: 0 |
| `overtime_hours` | Number | default: 0 |
| `overtime_rate_paise` | Number | default: 0 |
| `overtime_paise` | Number | default: 0 |
| `status` | String | enum: [draft, submitted, approved, void]; default: "draft" |
| `void_reason` | String | default: "" |
| `voided_by` | ObjectId | ref: User; default: null |
| `voided_at` | Date | default: null |
| `notes` | String | default: "" |
| `photo_url` | String | default: "" |
| `client_uuid` | String | - |
| `created_by` | ObjectId | ref: User; default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"worker_id":1,"work_date":1,"cycle_id":1}` ({"unique":true,"background":true})
- `{"farm_id":1,"client_uuid":1}` ({"unique":true,"partialFilterExpression":{"client_uuid":{"$type":"string"}},"background":true})

## 13. `worker_payments`

**Purpose:** Payments, advances, bonuses, and deductions recorded on a worker account.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `worker_id` | ObjectId | required; ref: User |
| `type` | String | required; enum: [settlement, advance, bonus, deduction] |
| `amount_paise` | Number | required |
| `mode` | String | enum: [cash, upi, bank]; default: "cash" |
| `payment_ref` | String | default: "" |
| `payment_date` | Date | required |
| `covers_from` | Date | default: null |
| `covers_to` | Date | default: null |
| `paid_by_user_id` | ObjectId | required; ref: User |
| `notes` | String | default: "" |
| `client_uuid` | String | - |
| `status` | String | enum: [draft, posted, reversed, void]; default: "posted" |
| `is_reversal` | Boolean | default: false |
| `reversal_of` | ObjectId | ref: WorkerPayment; default: null |
| `reversed_by_id` | ObjectId | ref: WorkerPayment; default: null |
| `reversed_at` | Date | default: null |
| `reversal_reason` | String | default: "" |
| `void_reason` | String | default: "" |
| `voided_by` | ObjectId | ref: User; default: null |
| `voided_at` | Date | default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"farm_id":1,"client_uuid":1}` ({"unique":true,"partialFilterExpression":{"client_uuid":{"$type":"string"}},"background":true})

## 14. `sales`

**Purpose:** Harvest sales with gross, deductions, and net proceeds per cycle.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `cycle_id` | ObjectId | required; ref: CropCycle |
| `plot_id` | ObjectId | ref: Plot; default: null |
| `sale_date` | Date | required |
| `crop_year` | Number | optional; computed from `sale_date` and farm `orchard_year_start_month` |
| `buyer_name` | String | default: "" |
| `buyer_type` | String | enum: [trader, mandi, direct, export]; default: "trader" |
| `lot_no` | String | default: "" |
| `grade` | String | enum: [A, B, other]; default: "A" |
| `quantity` | Number | required |
| `unit` | String | default: "kg" |
| `rate_paise` | Number | default: 0 |
| `gross_paise` | Number | required |
| `deductions` | Array | default: [] |
| `deductions_total_paise` | Number | default: 0 |
| `net_paise` | Number | required |
| `received_by_user_id` | ObjectId | ref: User; default: null |
| `payment_status` | String | enum: [unpaid, partial, paid]; default: "unpaid" |
| `receipt_photo_url` | String | default: "" |
| `vehicle_no` | String | default: "" |
| `client_uuid` | String | - |
| `status` | String | enum: [draft, posted, reversed, void]; default: "posted" |
| `is_reversal` | Boolean | default: false |
| `reversal_of` | ObjectId | ref: Sale; default: null |
| `reversed_by_id` | ObjectId | ref: Sale; default: null |
| `reversed_at` | Date | default: null |
| `reversal_reason` | String | default: "" |
| `void_reason` | String | default: "" |
| `voided_by` | ObjectId | ref: User; default: null |
| `voided_at` | Date | default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"farm_id":1,"cycle_id":1,"crop_year":1}` ({"background":true})
- `{"cycle_id":1,"crop_year":1}` ({"background":true})
- `{"farm_id":1,"client_uuid":1}` ({"unique":true,"partialFilterExpression":{"client_uuid":{"$type":"string"}},"background":true})

## 15. `receipts`

**Purpose:** Cash, UPI, or bank collections received against a sale.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `sale_id` | ObjectId | required; ref: Sale; indexed |
| `amount_paise` | Number | required |
| `received_on` | Date | required |
| `mode` | String | enum: [cash, upi, bank]; default: "cash" |
| `reference` | String | default: "" |
| `recorded_by` | ObjectId | required; ref: User |
| `status` | String | enum: [draft, posted, void]; default: "posted" |
| `void_reason` | String | default: "" |
| `voided_by` | ObjectId | ref: User; default: null |
| `voided_at` | Date | default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"sale_id":1}` ({"background":true})

## 16. `change_requests`

**Purpose:** Approval workflow queue for partner-submitted writes.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `entity_type` | String | required |
| `entity_id` | ObjectId | default: null |
| `action` | String | required; enum: [create, update, void] |
| `payload` | Mixed | required |
| `requested_by` | ObjectId | required; ref: User |
| `requested_at` | Date | required |
| `status` | String | enum: [pending, approved, rejected, withdrawn, expired]; default: "pending" |
| `decided_by` | ObjectId | ref: User; default: null |
| `decided_at` | Date | default: null |
| `decision_note` | String | default: "" |
| `applied_at` | Date | default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})

## 17. `audit_logs`

**Purpose:** Append-only audit trail of all writes and voids.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | ref: Farm; indexed; default: null |
| `user_id` | ObjectId | ref: User; default: null |
| `impersonated_by` | ObjectId | ref: User; default: null |
| `action` | String | required |
| `entity` | String | required |
| `entity_id` | String | default: null |
| `before` | Mixed | default: null |
| `after` | Mixed | default: null |
| `source` | String | default: "" |
| `ip` | String | default: "" |
| `user_agent` | String | default: "" |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"created_at":1}` ({"expireAfterSeconds":63072000,"background":true}) — 730-day TTL

## 18. `notifications`

**Purpose:** In-app notifications targeted to specific users.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `user_id` | ObjectId | required; ref: User; indexed |
| `farm_id` | ObjectId | ref: Farm; indexed; default: null |
| `type` | String | required |
| `title` | String | required |
| `body` | String | default: "" |
| `link` | String | default: "" |
| `read_at` | Date | default: null |
| `whatsapp_provider` | String | default: "" |
| `whatsapp_template` | String | default: "" |
| `whatsapp_status` | String | enum: ["", pending, sent, skipped, failed]; default: "" |
| `whatsapp_message_id` | String | default: "" |
| `whatsapp_attempts` | Number | default: 0 |
| `whatsapp_error` | String | default: "" |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"user_id":1}` ({"background":true})
- `{"farm_id":1}` ({"background":true})
- `{"created_at":1}` ({"expireAfterSeconds":7776000,"background":true}) — 90-day TTL

## 19. `mandi_prices`

**Purpose:** Cached APMC mandi market prices in paise per quintal.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `commodity` | String | required |
| `commodity_key` | String | required |
| `market` | String | required |
| `district` | String | default: "" |
| `state` | String | default: "" |
| `variety` | String | default: "" |
| `grade` | String | default: "" |
| `arrival_date` | Date | required |
| `min_paise` | Number | default: 0 |
| `max_paise` | Number | default: 0 |
| `modal_paise` | Number | default: 0 |
| `unit` | String | default: "quintal" |
| `fetched_at` | Date | required |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"commodity_key":1,"market":1,"arrival_date":1}` ({"unique":true,"background":true})
- `{"arrival_date":-1,"commodity_key":1}` ({"background":true})
- `{"market":1,"arrival_date":-1}` ({"background":true})
- `{"commodity_key":1,"district":1,"arrival_date":-1}` ({"background":true})

## 19b. `mandi_price_monthly`

**Purpose:** Monthly rolled-up mandi price averages preserved after raw `mandi_prices` older than 90 days are pruned.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `commodity_key` | String | required |
| `commodity` | String | default: "" |
| `district` | String | default: "" |
| `market` | String | required |
| `month` | String | required (`"YYYY-MM"`) |
| `min_paise` | Number | required (monthly avg min) |
| `max_paise` | Number | required (monthly avg max) |
| `modal_paise` | Number | required (monthly avg modal) |
| `sample_count` | Number | required |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"commodity_key":1,"district":1,"market":1,"month":1}` ({"unique":true,"background":true})
- `{"commodity_key":1,"market":1,"month":-1}` ({"background":true})

## 20. `weather_cache`

**Purpose:** Cached weather payloads with 12-hour TTL expiration.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `lat_round` | Number | required |
| `lng_round` | Number | required |
| `source` | String | required; enum: [nasa, openweather] |
| `date` | String | required |
| `payload` | Mixed | required |
| `fetched_at` | Date | required |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"fetched_at":1}` ({"expireAfterSeconds":43200,"background":true})

## 21. `user_places`

**Purpose:** Saved weather coordinates per user.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `user_id` | ObjectId | required; ref: User; indexed |
| `label` | String | required |
| `lat` | Number | required |
| `lng` | Number | required |
| `source` | String | enum: [`pinned`, `lgd`, `lgd_taluka_centre`, `nominatim`, `openweather`, `manual`]; default: `"manual"` |
| `accuracy_m` | Number | default: null (browser geolocation accuracy in metres for `pinned` places) |
| `is_default` | Boolean | default: false |
| `sort_order` | Number | default: 0 |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"user_id":1}` ({"background":true})

## 22. `commodities`

**Purpose:** Seeded and editable commodity master used to canonicalize raw APMC commodity names and support English/Marathi/alias search.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `canonical_name` | String | required |
| `canonical_key` | String | required; unique; lowercase |
| `names` | Embedded | Multilingual `{ en, mr, hi }` display names map; default: `{ en: "", mr: "", hi: "" }` |
| `category` | String | required; enum: [vegetable, fruit, grain, pulse, spice, other] |
| `aliases` | Array&lt;String&gt; | default: [] |
| `is_active` | Boolean | default: true |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"canonical_key":1}` ({"unique":true,"background":true})
- `{"category":1,"canonical_name":1}` ({"background":true})
- `{"aliases":1}` ({"background":true})

## 23. `villages`

**Purpose:** Local village gazetteer imported from India LGD (`data.gov.in`) and matched with GeoNames India coordinates (`CC BY 4.0`).

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `lgd_code` | Number | optional; unique sparse |
| `name` | String | required |
| `names` | Embedded | Multilingual `{ en, mr, hi }` display names map; default: `{ en: "", mr: "", hi: "" }` |
| `aliases` | Array&lt;String&gt; | default: [] |
| `district` | String | default: "" |
| `subdistrict` | String | default: "" |
| `state` | String | default: "Maharashtra" |
| `pincode` | String | default: "" |
| `lat` | Number | default: null |
| `lng` | Number | default: null |
| `source` | String | required; enum: [lgd, geonames, lgd+geonames, nominatim] |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"lgd_code":1}` ({"unique":true,"sparse":true,"background":true})
- `{"name":1}` ({"background":true})
- `{"names.mr":1}` ({"background":true})
- `{"names.hi":1}` ({"background":true})
- `{"names.en":1}` ({"background":true})
- `{"pincode":1}` ({"background":true})
- `{"aliases":1}` ({"background":true})
- `{"district":1,"subdistrict":1}` ({"background":true})
- Text index on `name`, `names.en`, `names.mr`, `names.hi`, `aliases`, `district`, `subdistrict` (`default_language: "none"`)

## 24. `market_sync_runs`

**Purpose:** Execution log of global APMC state-wide market sync runs (one entry per sync run across unique active farm states).

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `started_at` | Date | required |
| `finished_at` | Date | default: null |
| `states` | Array&lt;String&gt; | default: [] |
| `pages_fetched` | Number | default: 0 |
| `rows_upserted` | Number | default: 0 |
| `distinct_commodities` | Number | default: 0 |
| `distinct_markets` | Number | default: 0 |
| `duration_ms` | Number | default: 0 |
| `status` | String | required; enum: [running, succeeded, no_data_from_source, failed] |
| `upstream_status` | Number | default: null |
| `upstream_body_snippet` | String | default: "" (first 200 chars of upstream response) |
| `error` | String | default: "" |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"started_at":-1}` ({"background":true})
- `{"status":1,"finished_at":-1}` ({"background":true})

## 25. `job_runs`

**Purpose:** Durable execution log and DB-backed lock table for asynchronous scheduled/external maintenance jobs.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `job` | String | required; enum: [mandi-sync, mandi-retention, expire-requests, overdue-receivables, monthly-summary, daily-expense-reminder] |
| `status` | String | required; enum: [queued, running, succeeded, failed]; default: "queued" |
| `accepted_at` | Date | required |
| `started_at` | Date | default: null |
| `finished_at` | Date | default: null |
| `duration_ms` | Number | default: null |
| `summary` | Mixed | default: null |
| `error` | String | default: "" |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"job":1}` ({"unique":true,"partialFilterExpression":{"status":{"$in":["queued","running"]}},"background":true})
- `{"accepted_at":-1}` ({"background":true})

## 26. `spray_logs`

**Purpose:** Pesticide/fungicide spray logs per crop cycle with computed safe harvest dates (PHI) and active pre-harvest interval lock state.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `cycle_id` | ObjectId | required; ref: CropCycle |
| `plot_id` | ObjectId | ref: Plot; default: null |
| `applied_on` | Date | required |
| `chemical_name` | String | required |
| `dose` | Number | default: 0 |
| `dose_unit` | String | default: "ml/L" |
| `water_litres` | Number | default: 0 |
| `phi_days` | Number | required |
| `safe_harvest_date` | Date | required (`applied_on + phi_days`) |
| `applied_by` | String | default: "" |
| `notes` | String | default: "" |
| `photo_url` | String | default: "" |
| `client_uuid` | String | optional; partial unique per `(farm_id, client_uuid)` |
| `created_by` | ObjectId | ref: User; default: null |
| `status` | String | enum: [posted, void]; default: "posted" |
| `void_reason` | String | default: "" |
| `voided_by` | ObjectId | ref: User; default: null |
| `voided_at` | Date | default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1}` ({"background":true})
- `{"farm_id":1,"client_uuid":1}` ({"unique":true,"partialFilterExpression":{"client_uuid":{"$type":"string"}},"background":true})
- `{"farm_id":1,"cycle_id":1,"status":1,"safe_harvest_date":-1}` ({"background":true})
- `{"farm_id":1,"applied_on":-1}` ({"background":true})

## 27. `webauthn_credentials`

**Purpose:** Per-device WebAuthn (passkey / biometric) public key credentials tied to a user for passwordless session unlock without storing any PIN on the device.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `user_id` | ObjectId | required; ref: User; indexed |
| `farm_id` | ObjectId | ref: Farm; default: null |
| `credential_id` | String | required; unique (base64url) |
| `public_key` | String | required (base64url-encoded COSE public key) |
| `counter` | Number | required; default: 0; min: 0 |
| `transports` | [String] | default: [] |
| `device_label` | String | default: "" |
| `user_agent` | String | default: "" |
| `last_used_at` | Date | default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"user_id":1}` ({"background":true})
- `{"credential_id":1}` ({"unique":true,"background":true})

## 28. `webauthn_challenges`

**Purpose:** Ephemeral short-lived WebAuthn registration and authentication challenges (auto-expired via TTL).

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `user_id` | ObjectId | required; ref: User; indexed |
| `challenge` | String | required; unique |
| `type` | String | required; enum: [registration, authentication] |
| `expires_at` | Date | required; TTL index (`expireAfterSeconds: 0`) |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"challenge":1}` ({"unique":true,"background":true})
- `{"expires_at":1}` ({"expireAfterSeconds":0,"background":true})

## 29. `push_subscriptions`

**Purpose:** Browser Web Push subscriptions stored per user and device using self-hosted VAPID keys.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `user_id` | ObjectId | required; ref: User; indexed |
| `farm_id` | ObjectId | ref: Farm; default: null; indexed |
| `endpoint` | String | required; unique |
| `keys` | Embedded | `{ p256dh: String (required), auth: String (required) }` |
| `user_agent` | String | default: "" |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"user_id":1,"created_at":-1}` ({"background":true})
- `{"endpoint":1}` ({"unique":true,"background":true})

## 30. `period_locks`

**Purpose:** Farm-level month, season, or crop-year accounting period locks enforced on all dated financial writes (`409 PERIOD_LOCKED`).

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `scope_type` | String | required; enum: [month, season, year] |
| `label` | String | required |
| `lock_date` | Date | required (entries on or before this UTC date are refused) |
| `crop_year` | Number | default: null |
| `note` | String | default: "" |
| `is_active` | Boolean | default: true; indexed |
| `locked_by` | ObjectId | required; ref: User |
| `locked_at` | Date | required |
| `unlocked_by` | ObjectId | ref: User; default: null |
| `unlocked_at` | Date | default: null |
| `unlock_reason` | String | default: "" |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1,"is_active":1,"lock_date":-1}` ({"background":true})

## 31. `worker_rates`

**Purpose:** Effective-dated worker wage rate history so attendance computes using the rate active on `work_date`.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `worker_id` | ObjectId | required; ref: User; indexed |
| `wage_type` | String | required; enum: [daily, hourly, piece] |
| `daily_rate_paise` | Number | default: 0 |
| `hourly_rate_paise` | Number | default: 0 |
| `piece_rate_paise` | Number | default: 0 |
| `effective_from` | Date | required |
| `note` | String | default: "" |
| `created_by` | ObjectId | ref: User; default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1,"worker_id":1,"effective_from":-1}` ({"background":true})
- `{"farm_id":1,"worker_id":1,"effective_from":1}` ({"unique":true,"background":true})

## 32. `partner_advances`

**Purpose:** Dedicated partner advance & repayment records excluded from cycle expenses/crop cost while tracked separately on partner statements and posted to partner ledger.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `partnership_id` | ObjectId | required; ref: Partnership; indexed |
| `partner_user_id` | ObjectId | required; ref: User |
| `cycle_id` | ObjectId | required; ref: CropCycle |
| `kind` | String | enum: [advance, repayment]; default: "advance" |
| `amount_paise` | Number | required |
| `advance_date` | Date | required |
| `mode` | String | enum: [cash, upi, bank]; default: "cash" |
| `reference` | String | default: "" |
| `note` | String | default: "" |
| `ledger_entry_id` | ObjectId | ref: PartnerLedger; default: null |
| `status` | String | enum: [posted, reversed, void]; default: "posted" |
| `is_reversal` | Boolean | default: false |
| `reversal_of` | ObjectId | ref: PartnerAdvance; default: null |
| `reversed_by_id` | ObjectId | ref: PartnerAdvance; default: null |
| `reversed_at` | Date | default: null |
| `reversal_reason` | String | default: "" |
| `created_by` | ObjectId | ref: User; default: null |
| `client_uuid` | String | optional; partial unique per `(farm_id, client_uuid)` |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1,"client_uuid":1}` ({"unique":true,"partialFilterExpression":{"client_uuid":{"$type":"string"}},"background":true})
- `{"farm_id":1,"partnership_id":1,"advance_date":-1}` ({"background":true})

## 33. `crop_year_closings`

**Purpose:** Audit snapshot of closed crop years, period lock references, and carried-forward partner balances.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `crop_year` | Number | required |
| `cycle_id` | ObjectId | ref: CropCycle; default: null |
| `next_cycle_id` | ObjectId | ref: CropCycle; default: null |
| `lock_id` | ObjectId | required; ref: PeriodLock |
| `closing_date` | Date | required |
| `next_year_start_date` | Date | required |
| `total_revenue_paise` | Number | default: 0 |
| `total_expense_paise` | Number | default: 0 |
| `net_paise` | Number | default: 0 |
| `carried_balances` | Array | Embedded `{ partnership_id, next_partnership_id, partner_user_id, partner_name, balance_paise, closing_entry_id, opening_entry_id }` |
| `note` | String | default: "" |
| `closed_by` | ObjectId | required; ref: User |
| `closed_at` | Date | required |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1,"cycle_id":1,"crop_year":1}` ({"background":true})

## 34. `auth_sessions`

**Purpose:** Active refreshable device sessions per user supporting per-device listing, individual revocation, and force logout everywhere.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `user_id` | ObjectId | required; ref: User; indexed |
| `farm_id` | ObjectId | ref: Farm; default: null |
| `token_hash` | String | required (SHA-256 + bcrypt hash of active refresh JWT) |
| `device_label` | String | Parsed browser/OS label; default: "" |
| `user_agent` | String | default: "" |
| `ip` | String | default: "" |
| `remember_me` | Boolean | default: true |
| `last_active_at` | Date | required |
| `expires_at` | Date | required; TTL index (`expireAfterSeconds: 0`) |
| `revoked_at` | Date | default: null |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"user_id":1,"revoked_at":1,"last_active_at":-1}` ({"background":true})
- `{"expires_at":1}` ({"expireAfterSeconds":0,"background":true})

## 35. `login_events`

**Purpose:** Login history entries tracking time, IP, authentication method, and device for each user.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `user_id` | ObjectId | required; ref: User; indexed |
| `farm_id` | ObjectId | ref: Farm; default: null |
| `method` | String | required; enum: [pin, password, webauthn, otp, invite] |
| `device_label` | String | default: "" |
| `user_agent` | String | default: "" |
| `ip` | String | default: "" |
| `created_at` | Date | TTL index (365 days) |

**Indexes:**
- `{"user_id":1,"created_at":-1}` ({"background":true})
- `{"created_at":1}` ({"expireAfterSeconds":31536000,"background":true})

## 36. `expense_anomalies`

**Purpose:** Advisory statistical anomaly flags computed by the nightly `anomaly-scan` job from settled crop-cycle IQR distributions per `(crop, expense_category, area_unit)`. Never blocks writes or recomputes on read.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `expense_id` | ObjectId | required; ref: Expense |
| `cycle_id` | ObjectId | required; ref: CropCycle |
| `category_id` | ObjectId | required; ref: ExpenseCategory |
| `crop_key` | String | required |
| `area_unit` | String | required; enum: [guntha, acre, hectare] |
| `direction` | String | required; enum: [high, low] |
| `reason` | String | required |
| `expected_range_paise` | Object | `{ min: Number, max: Number }` |
| `actual_paise` | Number | required |
| `closed_cycles_count` | Number | required (>= 6) |
| `status` | String | enum: [active, dismissed]; default: "active" |
| `computed_at` | Date | required |
| `dismissed_at` | Date | default: null |
| `dismissed_by` | ObjectId | ref: User; default: null |
| `dismissal_reason` | String | default: "" |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1,"expense_id":1}` ({"unique":true,"background":true})
- `{"farm_id":1,"status":1,"computed_at":-1}` ({"background":true})

## 37. `price_forecasts`

**Purpose:** Pre-computed 7-day mandi modal price forecasts per `(commodity_key, market, target_date)` generated by the daily `forecast-refresh` job when at least 60 distinct arrival dates exist. Never computed on HTTP requests.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `commodity_key` | String | required; trim |
| `market` | String | required; trim |
| `target_date` | Date | required (00:00 UTC) |
| `predicted_modal_paise` | Number | required (>= 0) |
| `lower_paise` | Number | required (>= 0, symmetric lower band: `-max(5%, min(25%, 1.5 * stdDev(daily returns)))`) |
| `upper_paise` | Number | required (>= 0, symmetric upper band: `+max(5%, min(25%, 1.5 * stdDev(daily returns)))`) |
| `confidence` | String | required; enum: [low, medium] |
| `days_of_history` | Number | required (>= 60) |
| `ma7_paise` | Number | required (>= 0) |
| `ma28_paise` | Number | required (>= 0) |
| `slope_paise_per_day` | Number | required |
| `last_arrival_date` | Date | required |
| `computed_at` | Date | required |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"commodity_key":1,"market":1,"target_date":1}` ({"unique":true,"background":true})
- `{"commodity_key":1,"target_date":1}` ({"background":true})

## 38. `yield_estimates`

**Purpose:** Pre-computed per-cycle harvest yield estimates (`±15%` kg & quintal range) computed either from own closed-cycle plot+crop history (`own_history`, `>= 2` closed cycles) or farm-configured reference yields (`reference_table`) inside the nightly `yield-refresh` job or cycle area/close lifecycle events. Never recomputed on GET requests.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `cycle_id` | ObjectId | required; ref: CropCycle |
| `plot_id` | ObjectId | required; ref: Plot |
| `crop_key` | String | required; trim |
| `crop_name` | String | default: "" |
| `status` | String | required; enum: [ready, insufficient_data] |
| `source` | String | enum: [own_history, reference_table, ""]; default: "" |
| `reason` | String | default: "" |
| `area_acres` | Number | default: 0 |
| `yield_kg_per_acre` | Number | default: 0 |
| `history_cycles_count` | Number | default: 0 |
| `low_kg` | Number | default: 0 |
| `expected_kg` | Number | default: 0 |
| `high_kg` | Number | default: 0 |
| `low_qtl` | Number | default: 0 |
| `expected_qtl` | Number | default: 0 |
| `high_qtl` | Number | default: 0 |
| `basis_line_en` | String | default: "" |
| `basis_line_mr` | String | default: "" |
| `basis_line_hi` | String | default: "" |
| `computed_at` | Date | required |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"farm_id":1,"cycle_id":1}` ({"unique":true,"background":true})
- `{"farm_id":1,"plot_id":1,"crop_key":1}` ({"background":true})

## 39. `statement_verifications`

**Purpose:** Cryptographic head-hash registry for issued institutional Bank-ready Income Statements and Crop Insurance Claim Reports so `/verify/:hash` QR scans verify statement integrity and reveal only the issuing farm's name without exposing financial figures or other farms' data.

| Field | Type | Constraints / Default |
| --- | --- | --- |
| `farm_id` | ObjectId | required; ref: Farm; indexed |
| `cycle_id` | ObjectId | required; ref: CropCycle; indexed |
| `report_type` | String | required; enum: [bank_income, insurance_claim] |
| `crop_year` | Number | default: null |
| `head_hash` | String | required; unique SHA-256 hex digest |
| `farm_name` | String | required |
| `crop_name` | String | default: "" |
| `partner_name` | String | default: null |
| `entry_count` | Number | default: 0 |
| `settlement_status` | String | default: null |
| `attested_at` | Date | default: null |
| `issued_at` | Date | required |
| `_id` | ObjectId | - |
| `created_at` | Date | - |
| `updated_at` | Date | - |

**Indexes:**
- `{"head_hash":1}` ({"unique":true,"background":true})
- `{"farm_id":1,"cycle_id":1,"report_type":1}` ({"background":true})
