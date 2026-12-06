import { fetchText } from "../http";
import type { RawJobListing, SourceConnector, SourceRecord } from "../types";
import { asNonEmptyString, parseRssOrAtomXml } from "./shared";

const DEFAULT_WWR_FEED_URL =
  "https://weworkremotely.com/categories/remote-design-jobs.rss";

export const weworkremotelyConnector: SourceConnector = {
  type: "weworkremotely",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const feedUrl =
      asNonEmptyString(source.config.feedUrl) ?? DEFAULT_WWR_FEED_URL;
    const xml = await fetchText(feedUrl, {
      headers: {
        accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      },
    });

    return parseRssOrAtomXml(xml, {
      source,
      baseUrl: feedUrl,
      defaultWorkMode: "remote",
      splitCompanyFromTitle: true,
    });
  },
};
