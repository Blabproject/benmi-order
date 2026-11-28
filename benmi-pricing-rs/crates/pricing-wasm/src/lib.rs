use pricing_core::category_bundle::{self, CategoryBundleRule};
use rust_decimal::prelude::ToPrimitive;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BundleRuleInput {
    #[serde(alias = "bundle_qty")]
    bundle_qty: Option<usize>,
    #[serde(alias = "bundle_price")]
    bundle_price: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct BundleItemInput {
    price: f64,
    qty: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BundleResultOutput {
    category_total: f64,
    regular_total: f64,
    discount_amount: f64,
    bundle_count: u64,
    remainder_count: u64,
}

#[wasm_bindgen]
pub fn is_wasm_ready() -> bool {
    true
}

#[wasm_bindgen]
pub fn evaluate_purchase_prerequisite(
    rule: JsValue,
    excluded_item_id: &str,
    items: JsValue,
) -> Result<JsValue, JsValue> {
    use pricing_core::prerequisites::{evaluate_prerequisite, PrerequisiteOrderItem, PrerequisiteRule};

    let rule: PrerequisiteRule = serde_wasm_bindgen::from_value(rule)
        .map_err(|error| JsValue::from_str(&error.to_string()))?;
    let items: Vec<PrerequisiteOrderItem> = serde_wasm_bindgen::from_value(items)
        .map_err(|error| JsValue::from_str(&error.to_string()))?;
    let evaluation = evaluate_prerequisite(&rule, excluded_item_id, &items);
    serde_wasm_bindgen::to_value(&evaluation).map_err(|error| JsValue::from_str(&error.to_string()))
}

#[wasm_bindgen]
pub fn calculate_category_bundle(rule_val: JsValue, items_val: JsValue) -> Result<JsValue, JsValue> {
    let rule: Option<BundleRuleInput> = if rule_val.is_null() || rule_val.is_undefined() {
        None
    } else {
        serde_wasm_bindgen::from_value(rule_val).map_err(|e| JsValue::from_str(&e.to_string()))?
    };

    let items: Vec<BundleItemInput> = if items_val.is_null() || items_val.is_undefined() {
        Vec::new()
    } else {
        serde_wasm_bindgen::from_value(items_val).map_err(|e| JsValue::from_str(&e.to_string()))?
    };

    let rule = rule.and_then(|rule| {
        let price = Decimal::from_str_exact(&rule.bundle_price?.to_string()).ok()?;
        CategoryBundleRule::new(rule.bundle_qty? as u64, price)
    });
    let prices = items
        .into_iter()
        .map(|item| {
            let price = Decimal::from_str_exact(&item.price.to_string()).unwrap_or(Decimal::ZERO);
            (price, item.qty as u64)
        })
        .collect();
    let result = category_bundle::calculate_category_bundle(rule, prices);
    let res = BundleResultOutput {
        category_total: result.category_total.to_f64().unwrap_or(0.0),
        regular_total: result.regular_total.to_f64().unwrap_or(0.0),
        discount_amount: result.discount_amount.to_f64().unwrap_or(0.0),
        bundle_count: result.bundle_count,
        remainder_count: result.remainder_count,
    };

    serde_wasm_bindgen::to_value(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn calculate_round_total(
    catalog_val: JsValue,
    round_input_val: JsValue,
    round_number_val: Option<u32>,
    now_ms_val: Option<f64>,
) -> Result<JsValue, JsValue> {
    let catalog: pricing_core::OptionCatalog = serde_wasm_bindgen::from_value(catalog_val)
        .map_err(|e| JsValue::from_str(&format!("Invalid catalog: {e}")))?;

    let round_input: pricing_core::BuildRoundInput = serde_wasm_bindgen::from_value(round_input_val)
        .map_err(|e| JsValue::from_str(&format!("Invalid round input: {e}")))?;

    let round_number = round_number_val.unwrap_or(1);
    let now_ms = now_ms_val
        .map(|n| n as i64)
        .unwrap_or_else(|| js_sys::Date::now() as i64);

    match pricing_core::build_detail_round(&catalog, &round_input, round_number, None, now_ms) {
        Ok(round) => {
            serde_wasm_bindgen::to_value(&round)
                .map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
        }
        Err(err) => {
            Err(JsValue::from_str(&format!("BUILD_ROUND_ERROR: {}", err.code())))
        }
    }
}

#[wasm_bindgen]
pub fn validate_unified_cart(
    catalog_val: JsValue,
    items_val: JsValue,
    now_ms_val: Option<f64>,
) -> Result<JsValue, JsValue> {
    let catalog: pricing_core::OptionCatalog = serde_wasm_bindgen::from_value(catalog_val)
        .map_err(|e| JsValue::from_str(&format!("Invalid catalog: {e}")))?;

    let items: Vec<serde_json::Value> = serde_wasm_bindgen::from_value(items_val)
        .map_err(|e| JsValue::from_str(&format!("Invalid items: {e}")))?;

    let now_ms = now_ms_val
        .map(|n| n as i64)
        .unwrap_or_else(|| js_sys::Date::now() as i64);

    let res = pricing_core::validate_unified_order_items(&catalog, &items, now_ms);
    serde_wasm_bindgen::to_value(&res).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OptionSelectionOutput {
    groups: Vec<pricing_core::DetailGroup>,
    extra: f64,
}

#[wasm_bindgen]
pub fn validate_option_selection(
    catalog_val: JsValue,
    product_id: String,
    selections_val: JsValue,
    merchandise_subtotal_val: Option<f64>,
    now_ms_val: Option<f64>,
) -> Result<JsValue, JsValue> {
    let catalog: pricing_core::OptionCatalog = serde_wasm_bindgen::from_value(catalog_val)
        .map_err(|e| JsValue::from_str(&format!("Invalid catalog: {e}")))?;

    let selections: Vec<pricing_core::validator::SelectedGroupInput> = serde_wasm_bindgen::from_value(selections_val)
        .map_err(|e| JsValue::from_str(&format!("Invalid selections: {e}")))?;

    let merchandise_subtotal = merchandise_subtotal_val
        .and_then(|v| Decimal::from_str_exact(&v.to_string()).ok())
        .unwrap_or(Decimal::MAX);

    let now_ms = now_ms_val
        .map(|n| n as i64)
        .unwrap_or_else(|| js_sys::Date::now() as i64);

    match pricing_core::validate_option_selection(&catalog, &product_id, &selections, &[], merchandise_subtotal, now_ms) {
        Ok(res) => {
            let out = OptionSelectionOutput {
                groups: res.groups,
                extra: res.extra.to_f64().unwrap_or(0.0),
            };
            serde_wasm_bindgen::to_value(&out)
                .map_err(|e| JsValue::from_str(&format!("Serialization error: {e}")))
        }
        Err(err) => {
            Err(JsValue::from_str(&format!("OPTION_SELECTION_ERROR: {}", err.code())))
        }
    }
}
