// What both parts of the site need: a private network, the database, keys, storage for backups and a place for the
// package. `npm run azure -- create` uses this file.

param location string = resourceGroup().location
@description('Object id of the person who sets this up. They may add keys and read the backups.')
param ownerId string
param alertEmail string
@description('In the currency of the subscription. Azure sends a warning; it does not stop the spending.')
param monthlyBudget int = 50
param budgetStart string = utcNow('yyyy-MM-01')
@secure()
@description('Only the first time. Afterwards empty, so nothing is replaced.')
param newKeys object = {}

var id = uniqueString(resourceGroup().id)
var firstTime = !empty(newKeys)
var databaseName = 'ceyliving'
var roles = {
  secretsOfficer: 'b86a8fe4-44ce-4948-aee5-eccb2c155cd7'
  blobReader: '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1'
}

resource network 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: 'ceyliving-network'
  location: location
  properties: {
    addressSpace: { addressPrefixes: ['10.20.0.0/16'] }
    subnets: [
      {
        name: 'apps'
        properties: {
          addressPrefix: '10.20.1.0/26'
          delegations: [{ name: 'apps', properties: { serviceName: 'Microsoft.Web/serverFarms' } }]
        }
      }
      {
        name: 'database'
        properties: {
          addressPrefix: '10.20.2.0/28'
          delegations: [{ name: 'db', properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' } }]
        }
      }
    ]
  }
}

resource databaseZone 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: 'ceyliving.private.postgres.database.azure.com'
  location: 'global'

  resource link 'virtualNetworkLinks' = {
    name: 'ceyliving'
    location: 'global'
    properties: { registrationEnabled: false, virtualNetwork: { id: network.id } }
  }
}

// Only the private network reaches the database: it has no public address.
resource database 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: 'ceyliving-db-${id}'
  location: location
  sku: { name: 'Standard_B1ms', tier: 'Burstable' }
  properties: {
    version: '17'
    administratorLogin: 'ceyliving_owner'
    #disable-next-line use-secure-value-for-secure-inputs // it is part of the secure newKeys
    administratorLoginPassword: firstTime ? newKeys.databaseOwner : null
    storage: { storageSizeGB: 32, autoGrow: 'Enabled' }
    // Azure's own copies, to go back to any minute of the last two weeks. Ours are made besides these.
    backup: { backupRetentionDays: 14, geoRedundantBackup: 'Disabled' }
    highAvailability: { mode: 'Disabled' }
    network: {
      delegatedSubnetResourceId: '${network.id}/subnets/database'
      privateDnsZoneArmResourceId: databaseZone.id
    }
  }
  dependsOn: [databaseZone::link]

  resource ceyliving 'databases' = {
    name: databaseName
  }
}

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: 'ceyliving${id}'
  location: location
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false }
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'ceyliving-${id}'
  location: location
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
  }
}

resource ownerSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, ownerId, 'secrets')
  properties: {
    principalId: ownerId
    principalType: 'User'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.secretsOfficer)
  }
}

resource ownerUrl 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (firstTime) {
  parent: vault
  name: 'DATABASE-OWNER-URL'
  properties: {
    value: 'postgresql://ceyliving_owner:${newKeys.databaseOwner}@${database.properties.fullyQualifiedDomainName}:5432/${databaseName}?sslmode=verify-full'
  }
}
resource websiteUrl 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (firstTime) {
  parent: vault
  name: 'DATABASE-URL'
  properties: {
    value: 'postgresql://ceyliving_app:${newKeys.databaseWebsite}@${database.properties.fullyQualifiedDomainName}:5432/${databaseName}?sslmode=verify-full'
  }
}
resource authSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (firstTime) {
  parent: vault
  name: 'AUTH-SECRET'
  properties: { value: newKeys.auth }
}
resource visitorKey 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (firstTime) {
  parent: vault
  name: 'VISITOR-HASH-KEY'
  properties: { value: newKeys.visitor }
}
resource bankKey 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (firstTime) {
  parent: vault
  name: 'BANK-DETAILS-KEY'
  properties: { value: newKeys.bank }
}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'ceyliving${id}'
  location: location
  kind: 'StorageV2'
  sku: { name: 'Standard_ZRS' }
  properties: {
    accessTier: 'Cool'
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }

  resource blobs 'blobServices' = {
    name: 'default'

    resource backups 'containers' = {
      name: 'backups'

      // Nobody, the worker included, can change or delete a backup in its first 30 days.
      resource keep 'immutabilityPolicies' = {
        name: 'default'
        properties: { immutabilityPeriodSinceCreationInDays: 30 }
      }
    }
  }

  resource cleanUp 'managementPolicies' = {
    name: 'default'
    properties: {
      policy: {
        rules: [
          {
            name: 'old-backups'
            type: 'Lifecycle'
            definition: {
              filters: { blobTypes: ['blockBlob'], prefixMatch: ['backups/'] }
              actions: { baseBlob: { delete: { daysAfterCreationGreaterThan: 35 } } }
            }
          }
        ]
      }
    }
    dependsOn: [blobs]
  }
}

resource ownerBackups 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: storage
  name: guid(storage.id, ownerId, 'backups')
  properties: {
    principalId: ownerId
    principalType: 'User'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobReader)
  }
}

resource budget 'Microsoft.Consumption/budgets@2023-05-01' = {
  name: 'ceyliving'
  properties: {
    category: 'Cost'
    amount: monthlyBudget
    timeGrain: 'Monthly'
    timePeriod: { startDate: budgetStart }
    notifications: {
      almost: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 80
        thresholdType: 'Actual'
        contactEmails: [alertEmail]
      }
      expected: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 100
        thresholdType: 'Forecasted'
        contactEmails: [alertEmail]
      }
    }
  }
}

output registry string = registry.name
output vault string = vault.name
output website string = 'ceyliving-${id}'
