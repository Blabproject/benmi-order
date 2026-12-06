# Blab Explore store search rollout

## Cloudflare

Add the service binding `PUBLIC_EXPLORE_API` to the `benmi-order` Pages project in both deployment environments.

| Pages environment | Worker service |
| --- | --- |
| Production | `benmi-worker-official` |
| Preview | `platform-worker-staging` |

The public routes are `/stores`, `/stores/<tenantId>`, `/robots.txt`, and `/sitemap.xml` on `explore.blabfood.app`. Preview URLs on the project's Pages subdomains use the Staging binding and carry `noindex`. The Worker identifies its environment, so an incorrect binding produces a retryable error.

## Pilot release

1. Run `npm run check` and `npm run test:release` with Node 24. Validate the pages against Staging before the pilot, including HTML with JavaScript disabled, the two branch-specific addresses, and both legacy and current checkout links.
2. For a pilot, set the Production Worker to `EXPLORE_SEO_MODE=pilot` in `cloudflare.config.ts`. Deploy the Worker with `npm run deploy` in `benmi-worker-official`, then publish the Pages build from the same commit. Confirm the directory and sitemap list exactly `maozhanggui`, `qiaqiamawan1`, and `qiaqiamawan2`.
3. Check the canonical URL and `Restaurant` markup of all three pages in [Rich Results Test](https://search.google.com/test/rich-results). Verify the `blabfood.app` Domain property in [Search Console](https://search.google.com/search-console), submit `https://explore.blabfood.app/sitemap.xml`, and use live URL inspection for all three pages. Confirm the HTML shows the correct branch and the indexability check passes. In Cloudflare, check for blocks on Googlebot, OAI-SearchBot, and Bingbot on the public paths.
4. After all three checks pass, set the Production Worker mode to `public` in `cloudflare.config.ts` and redeploy the Worker. Eligible restaurants appear automatically as their public Marketplace data is published. Keep test tenants hidden in Marketplace or list their IDs in `EXPLORE_SEO_EXCLUDED_IDS`.
5. Submit the sitemap in Bing Webmaster Tools. For each verified Business Profile, the owner or authorized manager can link the Explore page as **Menu** and the existing checkout as **Online ordering**. Review indexed coverage, impressions, and clicks for brand and location queries after 7 and 30 days.

To reduce publication scope, redeploy the Worker in `pilot` or `off`. Profiles removed from the published set return `404` and leave the sitemap. The Explore directory shows an empty state when the mode is `off`.
