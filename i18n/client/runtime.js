(function (global) {
    'use strict';

    var SUPPORTED_LOCALES = ['zh-TW', 'en', 'vi'];
    var LOCALE_SHORT_LABELS = {
        'zh-TW': '中文',
        'en': 'EN',
        'vi': 'VI'
    };
    var LOCALE_NATIVE_LABELS = {
        'zh-TW': '繁體中文',
        'en': 'English',
        'vi': 'Tiếng Việt',
        'ja': '日本語',
        'ko': '한국어',
        'th': 'ภาษาไทย',
        'id': 'Bahasa Indonesia'
    };

    var CLIENT_I18N = /* __CLIENT_I18N_DICTIONARY__ */;

    function normalizeLocale(raw) {
        if (!raw) return null;
        var s = String(raw).trim();
        if (!s) return null;
        var lower = s.toLowerCase().replace(/_/g, '-');
        if (lower === 'zh-tw' || lower === 'zh-hant' || lower === 'zh' || lower === 'tw' || lower.indexOf('zh-hant') === 0 || lower.indexOf('zh-tw') === 0) {
            return 'zh-TW';
        }
        if (lower === 'vi' || lower === 'vn' || lower.indexOf('vi-') === 0) {
            return 'vi';
        }
        if (lower === 'en' || lower.indexOf('en-') === 0) {
            return 'en';
        }
        return null;
    }

    function readExplicitUrlLang() {
        try {
            if (!global.location) return null;
            var sp = new URLSearchParams(global.location.search || '');
            var direct = normalizeLocale(sp.get('lang'));
            if (direct) return direct;

            var liffState = sp.get('liff.state');
            if (liffState) {
                var decoded = liffState;
                try { decoded = decodeURIComponent(liffState); } catch (e) { }
                var qIdx = decoded.indexOf('?');
                var stateParams = new URLSearchParams(qIdx >= 0 ? decoded.slice(qIdx + 1).split('#')[0] : decoded);
                var fromState = normalizeLocale(stateParams.get('lang'));
                if (fromState) return fromState;
            }

            if (global.location.hash) {
                var h = global.location.hash.replace(/^#/, '');
                var hqIdx = h.indexOf('?');
                var hp = new URLSearchParams(hqIdx >= 0 ? h.slice(hqIdx + 1) : h);
                var fromHash = normalizeLocale(hp.get('lang'));
                if (fromHash) return fromHash;
            }
        } catch (e) { }
        return null;
    }

    function resolveTenantId(tenant) {
        if (tenant && tenant.id) return String(tenant.id);
        if (global.__INITIAL_TENANT_ID) return String(global.__INITIAL_TENANT_ID);
        if (typeof global.getTenantIdFromUrl === 'function') {
            var id = global.getTenantIdFromUrl();
            if (id) return String(id);
        }
        return 'benmi';
    }

    function resolveSupportedLocales(tenant) {
        if (!isI18nActiveForTenant(tenant)) {
            return [normalizeLocale(tenant && tenant.locale) || 'zh-TW'];
        }
        var base = ['zh-TW', 'en', 'vi'];
        if (tenant && Array.isArray(tenant.supportedLocales) && tenant.supportedLocales.length > 0) {
            var parsed = [];
            tenant.supportedLocales.forEach(function (loc) {
                var norm = normalizeLocale(loc);
                if (norm && parsed.indexOf(norm) === -1) parsed.push(norm);
            });
            var primary = normalizeLocale(tenant.locale) || 'zh-TW';
            if (parsed.indexOf(primary) === -1) parsed.unshift(primary);
            if (parsed.length > 0) return parsed;
        }
        return base;
    }

    function isI18nActiveForTenant(tenant) {
        if (!tenant) return false;
        if (tenant.i18nEnabled === true) return true;
        if (tenant.i18nEnabled === false) return false;
        var feats = Array.isArray(tenant.features) ? tenant.features : [];
        return feats.indexOf('multilingual') !== -1 || feats.indexOf('i18n') !== -1;
    }

    function syncLocaleGlobals(locale) {
        var resolved = normalizeLocale(locale) || 'zh-TW';
        global.currentClientLocale = resolved;
        global.currentLocale = resolved;
        if (global.document && global.document.documentElement) {
            global.document.documentElement.lang = resolved;
        }
        return resolved;
    }

    function detectNavigatorLocale(supported) {
        try {
            var liffLang = (typeof global.liff !== 'undefined' && typeof global.liff.getLanguage === 'function')
                ? global.liff.getLanguage()
                : '';
            var navLang = liffLang ||
                (global.navigator && (global.navigator.language || (Array.isArray(global.navigator.languages) ? global.navigator.languages[0] : ''))) ||
                '';
            if (!navLang) return null;
            var lower = String(navLang).trim().toLowerCase().replace(/_/g, '-');
            if (lower.indexOf('zh') === 0) {
                return supported.indexOf('zh-TW') !== -1 ? 'zh-TW' : null;
            }
            if (lower.indexOf('vi') === 0) {
                return supported.indexOf('vi') !== -1 ? 'vi' : (supported.indexOf('en') !== -1 ? 'en' : null);
            }
            if (lower.indexOf('en') === 0) {
                return supported.indexOf('en') !== -1 ? 'en' : null;
            }
            if (supported.indexOf('en') !== -1) return 'en';
        } catch (e) { }
        return null;
    }

    function initClientLocale(tenant) {
        var activeTenant = tenant || (global.bootstrapData && global.bootstrapData.tenant) || null;
        var primary = normalizeLocale(activeTenant && activeTenant.locale) || 'zh-TW';
        var explicitUrlLang = readExplicitUrlLang();
        var enabled = isI18nActiveForTenant(activeTenant);
        var supported = resolveSupportedLocales(activeTenant);

        if (global.isStaffOrderMode) {
            var staffDocLang = normalizeLocale(global.document && global.document.documentElement && global.document.documentElement.lang) || primary;
            var staffMenuLocale = enabled ? staffDocLang : primary;
            global.currentClientLocale = staffMenuLocale;
            global.currentLocale = staffMenuLocale;
            return staffMenuLocale;
        }

        if (!enabled) {
            return syncLocaleGlobals(primary);
        }

        var chosen = null;
        if (explicitUrlLang && (supported.indexOf(explicitUrlLang) !== -1 || SUPPORTED_LOCALES.indexOf(explicitUrlLang) !== -1)) {
            chosen = explicitUrlLang;
        }

        var tenantId = resolveTenantId(activeTenant);
        if (!chosen) {
            try {
                var saved = global.localStorage && global.localStorage.getItem('client_locale:' + tenantId);
                var normSaved = normalizeLocale(saved);
                if (normSaved && supported.indexOf(normSaved) !== -1) {
                    chosen = normSaved;
                }
            } catch (e) { }
        }

        if (!chosen) {
            var detected = detectNavigatorLocale(supported);
            if (detected) chosen = detected;
        }

        if (!chosen) chosen = primary;
        return syncLocaleGlobals(chosen);
    }

    function ct(key, vars) {
        var locale = normalizeLocale(global.currentClientLocale || global.currentLocale || (global.document && global.document.documentElement && global.document.documentElement.lang)) || 'zh-TW';
        var dict = CLIENT_I18N[locale] || CLIENT_I18N['zh-TW'];
        var fallbackDict = CLIENT_I18N['zh-TW'];
        var template = Object.prototype.hasOwnProperty.call(dict, key)
            ? dict[key]
            : (Object.prototype.hasOwnProperty.call(fallbackDict, key) ? fallbackDict[key] : key);

        if (typeof template !== 'string') return template;
        if (!vars || typeof vars !== 'object') return template;
        return template.replace(/\{([a-zA-Z0-9_]+)\}/g, function (_, name) {
            return Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null
                ? String(vars[name])
                : '';
        });
    }

    var FIELD_ALIASES = {
        badgeText: ['badge_text'],
        badge_text: ['badgeText'],
        title: ['name'],
        name: ['title'],
        subtitle: ['brandSubtitle', 'brand_subtitle'],
        brandSubtitle: ['brand_subtitle', 'subtitle'],
        brand_subtitle: ['brandSubtitle', 'subtitle'],
        brandName: ['brand_name'],
        brand_name: ['brandName'],
        address: ['storeAddress', 'store_address'],
        storeAddress: ['store_address', 'address'],
        store_address: ['storeAddress', 'address'],
        shortName: ['short_name'],
        short_name: ['shortName'],
        promoLabel: ['promo_label'],
        promo_label: ['promoLabel'],
        deliveryPolicy: ['delivery_policy'],
        delivery_policy: ['deliveryPolicy']
    };

    function pickFieldFromEntry(entry, field) {
        if (!entry || typeof entry !== 'object') return '';
        if (typeof entry[field] === 'string' && entry[field].trim()) return entry[field].trim();
        var snake = String(field || '').replace(/([A-Z])/g, function (m) { return '_' + m.toLowerCase(); });
        if (snake !== field && typeof entry[snake] === 'string' && entry[snake].trim()) return entry[snake].trim();
        var aliases = FIELD_ALIASES[field];
        if (Array.isArray(aliases)) {
            for (var i = 0; i < aliases.length; i++) {
                var a = aliases[i];
                if (typeof entry[a] === 'string' && entry[a].trim()) return entry[a].trim();
            }
        }
        return '';
    }

    function locText(entity, field, fallback) {
        var baseFallback = fallback !== undefined && fallback !== null
            ? String(fallback)
            : (entity && entity[field] !== undefined && entity[field] !== null ? String(entity[field]) : '');

        if (!entity || typeof entity !== 'object') return baseFallback;
        var locale = normalizeLocale(global.currentClientLocale || global.currentLocale || (global.document && global.document.documentElement && global.document.documentElement.lang)) || 'zh-TW';
        var i18n = entity.i18n;
        if (i18n && typeof i18n === 'object') {
            var directEntry = i18n[locale];
            var found = pickFieldFromEntry(directEntry, field);
            if (found) return found;

            // Check normalized keys inside i18n map if key casing differs
            var keys = Object.keys(i18n);
            for (var i = 0; i < keys.length; i++) {
                if (normalizeLocale(keys[i]) === locale) {
                    var normFound = pickFieldFromEntry(i18n[keys[i]], field);
                    if (normFound) return normFound;
                }
            }
        }
        return baseFallback;
    }

    function locSubOptionText(optionObj, subName) {
        var rawName = (subName && typeof subName === 'object')
            ? String(subName.name || '')
            : (subName !== undefined && subName !== null ? String(subName) : '');

        if (optionObj && typeof optionObj === 'object' && rawName) {
            var locale = normalizeLocale(global.currentClientLocale || global.currentLocale || (global.document && global.document.documentElement && global.document.documentElement.lang)) || 'zh-TW';
            var i18n = optionObj.i18n;
            if (i18n && typeof i18n === 'object') {
                var matchEntry = i18n[locale];
                if (!matchEntry) {
                    var keys = Object.keys(i18n);
                    for (var k = 0; k < keys.length; k++) {
                        if (normalizeLocale(keys[k]) === locale) {
                            matchEntry = i18n[keys[k]];
                            break;
                        }
                    }
                }
                var subMap = matchEntry && (matchEntry.sub_options || matchEntry.subOptions);
                if (subMap && typeof subMap === 'object' && typeof subMap[rawName] === 'string' && subMap[rawName].trim()) {
                    return subMap[rawName].trim();
                }
            }
        }

        if (subName && typeof subName === 'object') {
            return locText(subName, 'name', rawName);
        }
        if (!optionObj || typeof optionObj !== 'object') return rawName;
        var subs = optionObj.subOptions || optionObj.sub_options || [];
        if (Array.isArray(subs) && subs.length > 0) {
            for (var i = 0; i < subs.length; i++) {
                var sub = subs[i];
                if (!sub) continue;
                if (typeof sub === 'string') {
                    if (sub === rawName) return sub;
                } else if (sub.name === rawName || String(sub.id) === rawName) {
                    return locText(sub, 'name', sub.name || rawName);
                }
            }
        }
        return rawName;
    }

    function formatLocalizedHours(parsedHours, localeOverride) {
        var locale = normalizeLocale(localeOverride || global.currentClientLocale || 'zh-TW') || 'zh-TW';
        var dict = CLIENT_I18N[locale] || CLIENT_I18N['zh-TW'];
        var daysName = dict.days_short || ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        var nextTag = '<span style="font-size: 11px; background: #eff6ff; color: #2563eb; padding: 1px 5px; border-radius: 4px; font-weight: 800; border: 1px solid #bfdbfe; margin-right: 3px; vertical-align: middle;">' + dict.hours_next_day + '</span>';
        var formatShifts = function (shifts) {
            return shifts.map(function (s) {
                if (!s || !s.start || !s.end) return '';
                var startParts = String(s.start || '0:0').split(':').map(Number);
                var endParts = String(s.end || '0:0').split(':').map(Number);
                var isOvernight = ((endParts[0] * 60) + (endParts[1] || 0)) <= ((startParts[0] * 60) + (startParts[1] || 0));
                return s.start + ' - ' + (isOvernight ? nextTag : '') + s.end;
            }).filter(Boolean).join(', ');
        };

        var lines = [];
        for (var i = 1; i <= 7; i++) {
            var dayIndex = i % 7;
            var dayShifts = (parsedHours && (parsedHours[dayIndex] || parsedHours[String(dayIndex)])) || [];
            var hoursStr = dayShifts.length > 0 ? formatShifts(dayShifts) : '<span style="color: #dc2626;">' + dict.hours_off + '</span>';
            lines.push({ dayIndex: dayIndex, dayName: daysName[dayIndex], hoursHtml: hoursStr, isOff: dayShifts.length === 0 });
        }
        return {
            daysName: daysName,
            lines: lines,
            dict: dict,
            formatShifts: formatShifts
        };
    }

    function applyClientStaticI18n() {
        var doc = global.document;
        if (!doc) return;

        var textEls = doc.querySelectorAll('[data-i18n]');
        textEls.forEach(function (el) {
            var key = el.getAttribute('data-i18n');
            if (!key) return;
            var val = ct(key);
            if (typeof val === 'string') {
                el.textContent = val;
            }
        });

        var placeholderEls = doc.querySelectorAll('[data-i18n-placeholder]');
        placeholderEls.forEach(function (el) {
            var key = el.getAttribute('data-i18n-placeholder');
            if (!key) return;
            var val = ct(key);
            if (typeof val === 'string') {
                el.setAttribute('placeholder', val);
            }
        });

        var ariaEls = doc.querySelectorAll('[data-i18n-aria-label]');
        ariaEls.forEach(function (el) {
            var key = el.getAttribute('data-i18n-aria-label');
            if (!key) return;
            var val = ct(key);
            if (typeof val === 'string') {
                el.setAttribute('aria-label', val);
            }
        });

        var titleEls = doc.querySelectorAll('[data-i18n-title]');
        titleEls.forEach(function (el) {
            var key = el.getAttribute('data-i18n-title');
            if (!key) return;
            var val = ct(key);
            if (typeof val === 'string') {
                el.setAttribute('title', val);
            }
        });
    }

    function renderClientLanguageSwitcher(tenant) {
        var doc = global.document;
        if (!doc) return;
        var container = doc.getElementById('client-lang-switcher');
        if (!container) return;

        var activeTenant = tenant || (global.bootstrapData && global.bootstrapData.tenant) || null;
        var enabled = isI18nActiveForTenant(activeTenant);
        var supported = resolveSupportedLocales(activeTenant);
        var explicitUrlLang = readExplicitUrlLang();
        if (explicitUrlLang && supported.indexOf(explicitUrlLang) === -1) {
            supported = SUPPORTED_LOCALES.slice();
        }

        if (global.isStaffOrderMode || !enabled || supported.length < 2) {
            container.style.display = 'none';
            return;
        }

        var current = normalizeLocale(global.currentClientLocale || global.currentLocale) || 'zh-TW';
        var optionsHtml = supported.map(function (loc) {
            var label = LOCALE_NATIVE_LABELS[loc] || LOCALE_SHORT_LABELS[loc] || loc;
            var selectedAttr = (loc === current) ? ' selected' : '';
            return '<option value="' + loc + '"' + selectedAttr + '>' + label + '</option>';
        }).join('');

        var selectEl = doc.getElementById('client-lang-select');
        if (selectEl) {
            selectEl.innerHTML = optionsHtml;
            selectEl.value = current;
        } else {
            container.innerHTML = '<select id="client-lang-select" name="locale" class="client-lang-select" onchange="setClientLocale(this.value)">' + optionsHtml + '</select>';
        }
        container.style.display = 'flex';
    }

    function refreshOpenModalsForLocale() {
        try {
            if (global.UnifiedOptions && typeof global.UnifiedOptions.refresh === 'function') {
                global.UnifiedOptions.refresh();
            }
        } catch (e) { }
        try {
            if (typeof global.bundleRefreshLocale === 'function') {
                global.bundleRefreshLocale();
            }
        } catch (e) { }
    }

    function setClientLocale(locale) {
        var norm = normalizeLocale(locale) || 'zh-TW';
        var tenant = (global.bootstrapData && global.bootstrapData.tenant) || null;
        var tenantId = resolveTenantId(tenant);

        syncLocaleGlobals(norm);

        try {
            if (global.localStorage) {
                global.localStorage.setItem('client_locale:' + tenantId, norm);
            }
        } catch (e) { }

        applyClientStaticI18n();
        renderClientLanguageSwitcher(tenant);

        if (tenant && typeof global.applyTenantTheme === 'function') {
            global.applyTenantTheme(tenant, true);
        }
        if (typeof global.renderStoreOperatingHours === 'function') {
            global.renderStoreOperatingHours();
        }
        if (typeof global.renderDynamicCatalog === 'function') {
            global.renderDynamicCatalog();
        }
        if (global.bootstrapData && global.bootstrapData.customizations && typeof global.renderCustomizationsPanel === 'function') {
            global.renderCustomizationsPanel(global.bootstrapData.customizations);
        }
        if (typeof global.applyPickupConfig === 'function') {
            global.applyPickupConfig();
        }
        if (typeof global.syncPickupTimeDisplay === 'function') {
            global.syncPickupTimeDisplay();
        }
        if (typeof global.updateTotal === 'function') {
            global.updateTotal();
        }
        if (typeof global.updateFooterButtonState === 'function') {
            global.updateFooterButtonState();
        }
        refreshOpenModalsForLocale();
    }

    // Initialize early default cleanly without overriding an already-set locale
    if (!global.currentClientLocale) {
        var earlyUrlLang = readExplicitUrlLang();
        syncLocaleGlobals(earlyUrlLang || 'zh-TW');
    }

    var ClientI18n = {
        SUPPORTED_LOCALES: SUPPORTED_LOCALES,
        LOCALE_SHORT_LABELS: LOCALE_SHORT_LABELS,
        LOCALE_NATIVE_LABELS: LOCALE_NATIVE_LABELS,
        DICTIONARY: CLIENT_I18N,
        normalizeLocale: normalizeLocale,
        readExplicitUrlLang: readExplicitUrlLang,
        isI18nActiveForTenant: isI18nActiveForTenant,
        initClientLocale: initClientLocale,
        setClientLocale: setClientLocale,
        applyClientStaticI18n: applyClientStaticI18n,
        renderClientLanguageSwitcher: renderClientLanguageSwitcher,
        locText: locText,
        locSubOptionText: locSubOptionText,
        formatLocalizedHours: formatLocalizedHours,
        ct: ct
    };

    global.ClientI18n = ClientI18n;
    global.ct = ct;
    global.locText = locText;
    global.locSubOptionText = locSubOptionText;
    global.formatLocalizedHours = formatLocalizedHours;
    global.initClientLocale = initClientLocale;
    global.renderClientLanguageSwitcher = renderClientLanguageSwitcher;
    global.applyClientStaticI18n = applyClientStaticI18n;
    global.setClientLocale = setClientLocale;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ClientI18n;
    }
})(typeof window !== 'undefined' ? window : globalThis);
