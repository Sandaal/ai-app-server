// Prime Health on Azure: AI App Server with the nine agents on Azure Container
// Apps (one replica; data on an Azure Files NFS share), an Azure OpenAI
// deployment for the agents' model, and Key Vault for the model key, which
// the server reads with its managed identity. Images in a private registry,
// logs in Log Analytics. See ../README.md, "Deploy to Azure".
targetScope = 'resourceGroup'

@minLength(1)
@maxLength(40)
@description('azd environment name; used to name resources')
param environmentName string

param location string = resourceGroup().location

@description('true: create an Azure OpenAI account and a prime-chat deployment. false: use openAiEndpoint and openAiKey.')
@allowed(['true', 'false'])
param createOpenAiAccount string = 'true'
var createOpenAi = createOpenAiAccount == 'true'

@description('With createOpenAi false: your Azure OpenAI endpoint, whose deployment is named prime-chat')
param openAiEndpoint string = ''

@secure()
@description('With createOpenAi false: the key for openAiEndpoint (stored in Key Vault)')
param openAiKey string = ''

@description('The model behind prime-chat, and its version')
param modelName string = 'gpt-5.4-mini'
param modelVersion string = '2026-03-17'

@description('Deployment type: GlobalStandard, DataZoneStandard or Standard, whichever your subscription has quota for')
param modelSku string = 'GlobalStandard'

@description('Capacity in thousands of tokens per minute')
param modelCapacity int = 50

@description('Image for the server; azd deploy replaces it with the built one')
param serverImage string = 'mcr.microsoft.com/k8se/quickstart:latest'

@description('CPU cores and memory for the server (nine agents, two workers each)')
param cpu string = '2.0'
param memory string = '4Gi'

@description('1 keeps the server running; 0 lets it scale to zero when idle (much cheaper; the first request after an idle spell waits for it to start). Data is kept either way.')
@allowed(['0', '1'])
param minReplicas string = '1'

var token = toLower(uniqueString(subscription().id, resourceGroup().id, environmentName))
var tags = { 'azd-env-name': environmentName }

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-${token}'
  location: location
  tags: tags
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 30 }
}

resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: 'vnet-${token}'
  location: location
  tags: tags
  properties: {
    addressSpace: { addressPrefixes: ['10.40.0.0/16'] }
    subnets: [
      {
        name: 'apps'
        properties: {
          addressPrefix: '10.40.0.0/23'
          delegations: [{ name: 'aca', properties: { serviceName: 'Microsoft.App/environments' } }]
          serviceEndpoints: [{ service: 'Microsoft.Storage' }]
        }
      }
    ]
  }
}

// The embedded database needs NFS (or a disk); NFS shares need a premium FileStorage account.
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'st${token}'
  location: location
  tags: tags
  kind: 'FileStorage'
  sku: { name: 'Premium_LRS' }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: false // NFS v4.1 doesn't use HTTPS; access is limited to the subnet below
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    networkAcls: {
      defaultAction: 'Deny'
      virtualNetworkRules: [{ id: vnet.properties.subnets[0].id, action: 'Allow' }]
    }
  }
}

resource share 'Microsoft.Storage/storageAccounts/fileServices/shares@2023-05-01' = {
  name: '${storage.name}/default/aiapp-data'
  properties: { enabledProtocols: 'NFS', rootSquash: 'NoRootSquash', shareQuota: 100 }
}

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: 'cr${token}'
  location: location
  tags: tags
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false }
}

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${token}'
  location: location
  tags: tags
}

var acrPull = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
resource pull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, identity.id, acrPull)
  scope: registry
  properties: { roleDefinitionId: acrPull, principalId: identity.properties.principalId, principalType: 'ServicePrincipal' }
}

// --- The model -------------------------------------------------------------

resource openai 'Microsoft.CognitiveServices/accounts@2024-10-01' = if (createOpenAi) {
  name: 'oai-${token}'
  location: location
  tags: tags
  kind: 'OpenAI'
  sku: { name: 'S0' }
  properties: { customSubDomainName: 'oai-${token}', publicNetworkAccess: 'Enabled' }
}

resource chat 'Microsoft.CognitiveServices/accounts/deployments@2024-10-01' = if (createOpenAi) {
  parent: openai
  name: 'prime-chat'
  sku: { name: modelSku, capacity: modelCapacity }
  properties: { model: { format: 'OpenAI', name: modelName, version: modelVersion } }
}

// --- The model key, in Key Vault -----------------------------------------------

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'kv-${token}'
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 7
  }
}

resource modelKey 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: vault
  name: 'azure-openai-api-key'
  properties: { value: createOpenAi ? openai!.listKeys().key1 : openAiKey }
}

var secretsUser = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
resource readSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(vault.id, identity.id, secretsUser)
  scope: vault
  properties: { roleDefinitionId: secretsUser, principalId: identity.properties.principalId, principalType: 'ServicePrincipal' }
}

// --- The server --------------------------------------------------------------

resource env 'Microsoft.App/managedEnvironments@2025-01-01' = {
  name: 'cae-${token}'
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: { customerId: logs.properties.customerId, sharedKey: logs.listKeys().primarySharedKey }
    }
    vnetConfiguration: { infrastructureSubnetId: vnet.properties.subnets[0].id }
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
  }
}

resource envStorage 'Microsoft.App/managedEnvironments/storages@2025-01-01' = {
  parent: env
  name: 'aiapp-data'
  properties: {
    nfsAzureFile: { server: '${storage.name}.file.${environment().suffixes.storage}', shareName: '/${storage.name}/aiapp-data', accessMode: 'ReadWrite' }
  }
  dependsOn: [share]
}

resource server 'Microsoft.App/containerApps@2025-01-01' = {
  name: 'ca-prime-${token}'
  location: location
  tags: union(tags, { 'azd-service-name': 'server' })
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${identity.id}': {} } }
  properties: {
    environmentId: env.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: { external: true, targetPort: 8080, transport: 'auto', allowInsecure: false }
      registries: [{ server: registry.properties.loginServer, identity: identity.id }]
    }
    template: {
      containers: [
        {
          name: 'server'
          image: serverImage
          resources: { cpu: json(cpu), memory: memory }
          env: [
            { name: 'AIAPP_DATA_DIR', value: '/data' }
            { name: 'AZURE_OPENAI_ENDPOINT', value: createOpenAi ? openai!.properties.endpoint : openAiEndpoint }
            { name: 'AZURE_KEY_VAULT_URL', value: vault.properties.vaultUri }
            { name: 'AZURE_CLIENT_ID', value: identity.properties.clientId } // the identity that reads Key Vault
          ]
          volumeMounts: [{ volumeName: 'data', mountPath: '/data' }]
          probes: [
            { type: 'Startup', httpGet: { path: '/health', port: 8080 }, periodSeconds: 5, failureThreshold: 60 }
            { type: 'Liveness', httpGet: { path: '/health', port: 8080 }, periodSeconds: 15 }
            { type: 'Readiness', httpGet: { path: '/health', port: 8080 }, periodSeconds: 5 }
          ]
        }
      ]
      // One replica: two servers must never open the same data volume.
      scale: { minReplicas: int(minReplicas), maxReplicas: 1 }
      volumes: [{ name: 'data', storageType: 'NfsAzureFile', storageName: envStorage.name }]
    }
  }
  dependsOn: [pull, readSecrets, modelKey, chat]
}

output AZURE_CONTAINER_REGISTRY_ENDPOINT string = registry.properties.loginServer
output SERVER_NAME string = server.name
output SERVER_URL string = 'https://${server.properties.configuration.ingress.fqdn}'
output DEMO_PAGE string = 'https://${server.properties.configuration.ingress.fqdn}/apps/customer-care/'
