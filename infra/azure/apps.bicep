// The website and the worker, on one small server. `npm run azure -- release` uses this file.

param location string = resourceGroup().location
@description('The package to run, for example ceyliving:1a2b3c4')
param image string
@description('Ids of the only people who can open the test site. Empty opens it to everyone.')
param testers array
@description('Entra app that signs the testers in')
param signInAppId string
param turnstileSiteKey string
param emailFrom string
param alertEmail string
param firstAdminEmail string
param backupPublicKey string

var id = uniqueString(resourceGroup().id)
var vaultName = 'ceyliving-${id}'
var websiteName = 'ceyliving-${id}'
var workerName = 'ceyliving-worker-${id}'
var roles = {
  secretsUser: '4633458b-17de-408a-b874-0445c86b69e6'
  registryPull: '7f951dda-4ed3-4680-a7ca-43fe172d538d'
  blobContributor: 'ba92f5b4-2d11-453d-a403-e96b0029c9fe'
}
// The database owner's address is only for the worker.
var sharedSecrets = [
  'DATABASE-URL'
  'AUTH-SECRET'
  'VISITOR-HASH-KEY'
  'BANK-DETAILS-KEY'
  'TURNSTILE-SECRET-KEY'
  'SMTP-URL'
]
var workerSecrets = concat(sharedSecrets, ['DATABASE-OWNER-URL'])

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = { name: 'ceyliving${id}' }
resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = { name: vaultName }
resource network 'Microsoft.Network/virtualNetworks@2024-05-01' existing = { name: 'ceyliving-network' }
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = {
  name: 'ceyliving${id}'
  resource blobs 'blobServices' existing = {
    name: 'default'
    resource backups 'containers' existing = { name: 'backups' }
  }
}
resource secrets 'Microsoft.KeyVault/vaults/secrets@2023-07-01' existing = [
  for name in workerSecrets: { parent: vault, name: name }
]

resource server 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: 'ceyliving'
  location: location
  kind: 'linux'
  sku: { name: 'B1' }
  properties: { reserved: true }
}

var settings = [
  { name: 'SITE_URL', value: 'https://${websiteName}.azurewebsites.net' }
  { name: 'TURNSTILE_SITE_KEY', value: turnstileSiteKey }
  { name: 'EMAIL_FROM', value: emailFrom }
  { name: 'TRUSTED_PROXIES', value: '1' }
  { name: 'PORT', value: '8080' }
  { name: 'WEBSITES_PORT', value: '8080' }
  { name: 'WEBSITES_ENABLE_APP_SERVICE_STORAGE', value: 'false' }
  { name: 'WEBSITES_CONTAINER_START_TIME_LIMIT', value: '900' }
]
var secretSettings = [
  for name in workerSecrets: {
    name: replace(name, '-', '_')
    value: '@Microsoft.KeyVault(SecretUri=https://${vaultName}${environment().suffixes.keyvaultDns}/secrets/${name}/)'
  }
]
var siteConfig = {
  linuxFxVersion: 'DOCKER|${registry.properties.loginServer}/${image}'
  acrUseManagedIdentityCreds: true
  alwaysOn: true
  http20Enabled: true
  ftpsState: 'Disabled'
  minTlsVersion: '1.2'
  scmMinTlsVersion: '1.2'
  httpLoggingEnabled: true
  logsDirectorySizeLimit: 35
}

resource website 'Microsoft.Web/sites@2023-12-01' = {
  name: websiteName
  location: location
  kind: 'app,linux,container'
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: server.id
    httpsOnly: true
    virtualNetworkSubnetId: '${network.id}/subnets/apps'
    siteConfig: union(siteConfig, {
      appCommandLine: 'sh /app/scripts/website.sh'
      appSettings: concat(settings, take(secretSettings, length(sharedSecrets)))
    })
  }

  // Before anything of the site opens, visitors sign in with Microsoft, and only the testers get through.
  resource signIn 'config' = {
    name: 'authsettingsV2'
    properties: {
      platform: { enabled: !empty(testers) }
      globalValidation: {
        requireAuthentication: !empty(testers)
        unauthenticatedClientAction: 'RedirectToLoginPage'
        redirectToProvider: 'azureactivedirectory'
      }
      identityProviders: {
        azureActiveDirectory: {
          enabled: !empty(testers)
          registration: {
            clientId: signInAppId
            openIdIssuer: '${environment().authentication.loginEndpoint}${subscription().tenantId}/v2.0'
          }
          validation: {
            defaultAuthorizationPolicy: { allowedPrincipals: { identities: testers } }
          }
        }
      }
      login: { tokenStore: { enabled: false } }
    }
  }
  resource noFtp 'basicPublishingCredentialsPolicies' = { name: 'ftp', properties: { allow: false } }
  resource noPassword 'basicPublishingCredentialsPolicies' = { name: 'scm', properties: { allow: false } }
}

resource worker 'Microsoft.Web/sites@2023-12-01' = {
  name: workerName
  location: location
  kind: 'app,linux,container'
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: server.id
    httpsOnly: true
    publicNetworkAccess: 'Disabled'
    virtualNetworkSubnetId: '${network.id}/subnets/apps'
    siteConfig: union(siteConfig, {
      appCommandLine: 'sh /app/scripts/worker.sh'
      appSettings: concat(settings, secretSettings, [
        { name: 'BACKUP_PUBLIC_KEY', value: backupPublicKey }
        { name: 'BACKUP_STORAGE_URL', value: '${storage.properties.primaryEndpoints.blob}backups' }
        { name: 'ALERT_EMAIL', value: alertEmail }
        { name: 'FIRST_ADMIN_EMAIL', value: firstAdminEmail }
      ])
    })
  }
  resource noFtp 'basicPublishingCredentialsPolicies' = { name: 'ftp', properties: { allow: false } }
  resource noPassword 'basicPublishingCredentialsPolicies' = { name: 'scm', properties: { allow: false } }
}

// Each part may read only the keys it needs.
resource websiteKeys 'Microsoft.Authorization/roleAssignments@2022-04-01' = [
  for (name, i) in sharedSecrets: {
    scope: secrets[i]
    name: guid(vault.id, name, websiteName)
    properties: {
      principalId: website.identity.principalId
      principalType: 'ServicePrincipal'
      roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.secretsUser)
    }
  }
]
resource workerKeys 'Microsoft.Authorization/roleAssignments@2022-04-01' = [
  for (name, i) in workerSecrets: {
    scope: secrets[i]
    name: guid(vault.id, name, workerName)
    properties: {
      principalId: worker.identity.principalId
      principalType: 'ServicePrincipal'
      roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.secretsUser)
    }
  }
]
resource websitePull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: registry
  name: guid(registry.id, websiteName)
  properties: {
    principalId: website.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.registryPull)
  }
}
resource workerPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: registry
  name: guid(registry.id, workerName)
  properties: {
    principalId: worker.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.registryPull)
  }
}
resource workerBackups 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: storage::blobs::backups
  name: guid(storage.id, workerName, 'backups')
  properties: {
    principalId: worker.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor)
  }
}

output website string = 'https://${website.properties.defaultHostName}'
