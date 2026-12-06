import { fetchText } from "../http";
import type { RawJobListing, SourceConnector, SourceRecord } from "../types";
import { asNonEmptyString, inferWorkMode, parseRssOrAtomXml } from "./shared";

export const rssConnector: SourceConnector = {
  type: "rss",

  async fetchListings(source: SourceRecord): Promise<RawJobListing[]> {
    const feedUrl = asNonEmptyString(source.config.feedUrl);
    if (!feedUrl) {
      throw new Error(`RSS source "${source.name}" requires config.feedUrl`);
    }

    const xml = await fetchText(feedUrl, {
      headers: {
        accept:
          "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      },
    });

    const defaultWorkMode = inferWorkMode(
      asNonEmptyString(source.config.workModeHint),
    );

    return parseRssOrAtomXml(xml, {
      source,
      baseUrl: feedUrl,
      defaultWorkMode,
    });
  },
};
