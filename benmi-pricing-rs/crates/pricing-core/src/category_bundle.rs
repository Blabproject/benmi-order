use crate::types::CategoryRow;
use rust_decimal::Decimal;
use serde_json::Value;
use std::cmp::Reverse;
use std::num::NonZeroU64;

#[derive(Clone, Copy)]
pub struct CategoryBundleRule {
    quantity: NonZeroU64,
    price: Decimal,
}

impl CategoryBundleRule {
    pub fn new(quantity: u64, price: Decimal) -> Option<Self> {
        Some(Self {
            quantity: NonZeroU64::new(quantity)?,
            price,
        })
    }

    fn from_catalog(value: &Value) -> Option<Self> {
        let parsed;
        let rule = if let Some(json) = value.as_str() {
            parsed = serde_json::from_str(json).ok()?;
            &parsed
        } else {
            value
        };
        let quantity = rule.get("bundle_qty")?.as_u64()?;
        let price = match rule.get("bundle_price")? {
            Value::String(price) => price.parse().ok()?,
            price => Decimal::from_str_exact(&price.as_f64()?.to_string()).ok()?,
        };
        Self::new(quantity, price)
    }
}

pub struct CategoryBundleResult {
    pub regular_total: Decimal,
    pub category_total: Decimal,
    pub discount_amount: Decimal,
    pub bundle_count: u64,
    pub remainder_count: u64,
}

/// Prices complete bundles using the highest-priced units first.
pub fn calculate_category_bundle(
    rule: Option<CategoryBundleRule>,
    mut items: Vec<(Decimal, u64)>,
) -> CategoryBundleResult {
    let regular_total = items
        .iter()
        .map(|(price, quantity)| *price * Decimal::from(*quantity))
        .sum();
    let total_quantity: u64 = items.iter().map(|(_, quantity)| *quantity).sum();
    let Some(rule) = rule.filter(|rule| total_quantity >= rule.quantity.get()) else {
        return CategoryBundleResult {
            regular_total,
            category_total: regular_total,
            discount_amount: Decimal::ZERO,
            bundle_count: 0,
            remainder_count: total_quantity,
        };
    };
    let bundle_quantity = rule.quantity.get();
    let bundle_count = total_quantity / bundle_quantity;
    let remainder_count = total_quantity % bundle_quantity;

    items.sort_unstable_by_key(|(price, _)| Reverse(*price));
    let mut units_to_bundle = total_quantity - remainder_count;
    let mut bundled_regular_total = Decimal::ZERO;
    let mut remainder_total = Decimal::ZERO;
    for (price, quantity) in items {
        let bundled = quantity.min(units_to_bundle);
        bundled_regular_total += price * Decimal::from(bundled);
        remainder_total += price * Decimal::from(quantity - bundled);
        units_to_bundle -= bundled;
    }
    let bundle_total = rule.price * Decimal::from(bundle_count);

    CategoryBundleResult {
        regular_total,
        category_total: bundle_total + remainder_total,
        discount_amount: (bundled_regular_total - bundle_total).max(Decimal::ZERO),
        bundle_count,
        remainder_count,
    }
}

pub(crate) fn category_bundle_discount<'a>(
    categories: &[CategoryRow],
    items: impl Iterator<Item = (&'a str, Decimal, u64)> + Clone,
) -> Decimal {
    categories
        .iter()
        .filter_map(|category| {
            let rule = CategoryBundleRule::from_catalog(category.pricing_rules.as_ref()?)?;
            let prices = items
                .clone()
                .filter(|(category_id, _, _)| *category_id == category.id)
                .map(|(_, price, quantity)| (price, quantity))
                .collect();
            Some(calculate_category_bundle(Some(rule), prices).discount_amount)
        })
        .sum()
}
