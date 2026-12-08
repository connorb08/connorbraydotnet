import { ClusterApps } from "./apps/index";

const apps = new ClusterApps("cluster-apps");

export const createdApps = apps.apps;
export const vaultInternalCaCert = apps.vault.internalCaCert;
export const couchDbAdminPassword = apps.couchdb.adminPassword;
export const authentikUrl = `https://${apps.gateway.hostname}`;
export const postgresqlHost = apps.postgresql.host;
export const postgresqlBackupSshPublicKey = apps.postgresql.backupSshPublicKey;
export const brayDomainName = apps.gateway.brayDomainName;
export const netbirdUrl = `https://${apps.netbird.hostname}`;
export const netbirdProxyDomain = apps.netbirdProxy.domain;
export const vikunjaUrl = apps.vikunja.url;
export const vikunjaOidcClientId = apps.vikunja.clientId;
export const vikunjaOidcClientSecret = apps.vikunja.clientSecret;
export const portainerUrl = apps.portainer.url;
export const portainerOidcClientId = apps.portainer.clientId;
export const portainerOidcClientSecret = apps.portainer.clientSecret;
export const portainerAdminPassword = apps.portainer.adminPassword;
export const grafanaUrl = apps.monitoring.grafanaUrl;
export const grafanaServiceAccountToken = apps.monitoring.grafanaServiceAccountToken;
