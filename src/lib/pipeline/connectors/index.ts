import type { ConnectorType, SourceConnector } from "../types";
import { ashbyConnector } from "./ashby";
import { greenhouseConnector } from "./greenhouse";
import { himalayasConnector } from "./himalayas";
import { htmlBoardConnector } from "./html-board";
import { jobicyConnector } from "./jobicy";
import { jsearchConnector } from "./jsearch";
import { leverConnector } from "./lever";
import { remoteokConnector } from "./remoteok";
import { remotiveConnector } from "./remotive";
import { rssConnector } from "./rss";
import { serpapiConnector } from "./serpapi";
import { weworkremotelyConnector } from "./weworkremotely";

const CONNECTOR_REGISTRY: Record<ConnectorType, SourceConnector> = {
  greenhouse: greenhouseConnector,
  lever: leverConnector,
  ashby: ashbyConnector,
  remoteok: remoteokConnector,
  weworkremotely: weworkremotelyConnector,
  remotive: remotiveConnector,
  jobicy: jobicyConnector,
  himalayas: himalayasConnector,
  rss: rssConnector,
  html_board: htmlBoardConnector,
  serpapi: serpapiConnector,
  jsearch: jsearchConnector,
};

export function getConnector(type: ConnectorType): SourceConnector {
  const connector = CONNECTOR_REGISTRY[type];
  if (!connector) {
    throw new Error(`Unsupported connector type: ${String(type)}`);
  }
  return connector;
}

export {
  ashbyConnector,
  greenhouseConnector,
  himalayasConnector,
  htmlBoardConnector,
  jobicyConnector,
  jsearchConnector,
  leverConnector,
  remoteokConnector,
  remotiveConnector,
  rssConnector,
  serpapiConnector,
  weworkremotelyConnector,
};
