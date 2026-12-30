# MarketSense AI

Plateforme d'analyse fondamentale de XAUUSD, organisée selon l'architecture documentée dans `docs/image` : React, NestJS, service IA Python/FastAPI et PostgreSQL.

## Démarrage

- Prérequis : Node.js 20+, npm, Python 3.11+ et Docker Desktop.
- `docker compose up -d --build` construit et démarre l'ensemble de la plateforme.
- Interface et prototype d'authentification : `http://localhost:5173`.
- API NestJS : `http://localhost:3000/api/health`.
- Authentification : `POST /api/auth/register` et `POST /api/auth/login` via le frontend ; les comptes sont stockés dans PostgreSQL avec un mot de passe haché.
- Service IA FastAPI : `http://localhost:8000/docs`.
- PostgreSQL : port hôte `5433` (port conteneur `5432`), base `marketsense`, identifiants de développement `marketsense` / `marketsense_dev`.
- `docker compose ps` vérifie l'état des services ; `docker compose logs -f` suit leurs journaux.
- `docker compose down` arrête les services sans supprimer les données PostgreSQL.

Les données affichées dans l'interface sont des exemples de démonstration. Aucun résultat de prédiction ou flux d'actualité réel n'est fourni à ce stade. Les prédictions devront être évaluées et versionnées avant tout usage opérationnel.

## Structure

`apps/web` contient l'interface React, `apps/api` l'API métier NestJS, `apps/ai` le service Python/FastAPI et `docs/image` les diagrammes de conception fournis.

## Analyse fondamentale

Les consultations sont publiques :

- `GET /api/fundamental-analysis/stats`
- `GET /api/fundamental-analysis/status`
- `GET /api/fundamental-analysis/latest`
- `GET /api/news/:id/analysis/status`

Le déclenchement manuel `POST /api/news/:id/analyze` reste protégé par JWT et rôle `ADMIN`. Les réponses publiques masquent les champs internes de lease, de retry et d'usage. Le contrat détaillé, les filtres, les exemples et les limites sont documentés dans [`docs/fundamental-analysis-api.md`](docs/fundamental-analysis-api.md).

## Livraison DevOps (projet EMSI)

La chaîne est préparée avec GitHub Actions, GHCR, Docker, Terraform, Ansible et Kubernetes. Les pushes/MR lancent build et tests; les pushes construisent des images taguées par SHA, les scannent avec Trivy et les publient dans GHCR. Les déploiements vers Azure AKS restent désactivés par défaut: activer `DEPLOY_STAGING=true` sur `develop` ou `DEPLOY_PRODUCTION=true` sur `main` après avoir configuré Azure OIDC et les secrets runtime. La production peut aussi demander une approbation via la protection de l'environnement GitHub `production`. Le rollback automatique est lancé si le rollout de production échoue.

### Démarrage local

```powershell
docker compose up -d --build
```

### Azure AKS et déploiement

1. Installer Terraform, Azure CLI, kubectl et Ansible. Se connecter avec `az login`, puis lancer `terraform init`, `terraform plan -var='azure_subscription_id=ID_DE_LA_SOUSCRIPTION'` et `terraform apply` dans `infra/terraform`. Le cluster utilise le tier AKS Free; les VM, disques, adresses IP et le réseau sont facturés. Dans le portail EMSI testé pour ce projet, East US est bloqué par une policy Azure et West Europe demande du quota pour `Standard_D2as_v5` (2 vCPU). Le portail affichait environ 75,92 USD/mois pour la VM seule; les autres ressources s’ajoutent. `terraform destroy` supprime les ressources du cluster.
2. Pour un état Terraform distant, créer un Storage Account et un container privé, copier `backend.tf.example` vers `backend.tf`, remplacer les valeurs d'exemple puis `terraform init -reconfigure`. Ne commite pas `backend.tf`.
3. Pour GitHub Actions, créer une application Microsoft Entra et un credential fédéré OIDC pour ce dépôt. Le sujet doit correspondre à l'environnement GitHub qui déploie (`repo:Aymane01-04/projet-Devops:environment:staging` ou `repo:Aymane01-04/projet-Devops:environment:production`). Accorder à cette application les rôles Azure `Azure Kubernetes Service Cluster User Role` et `Azure Kubernetes Service RBAC Admin` sur le cluster.
4. Dans les variables GitHub Actions (ou celles des environnements), définir `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP` et `AZURE_AKS_CLUSTER_NAME`. Aucun secret kubeconfig ni mot de passe Azure n'est nécessaire avec OIDC.
5. Définir les secrets d'environnement `DB_PASSWORD`, `JWT_SECRET`, `AI_INTERNAL_TOKEN` et `GRAFANA_ADMIN_PASSWORD`; `GEMINI_API_KEY` est facultatif. Publier GHCR en public ou ajouter un `imagePullSecret` dans les namespaces `staging` et `production`.
6. Activer `DEPLOY_STAGING=true` ou `DEPLOY_PRODUCTION=true` comme variable de dépôt, puis protéger l'environnement `production` avec une approbation manuelle.
7. Les déploiements demandent un Ingress NGINX, une classe de stockage CSI, `metrics-server`, un nom DNS et un certificat TLS. Remplacer `marketsense.example.com` dans l'Ingress et `WEB_ORIGIN` par ton domaine.

L'infrastructure AKS est décrite par Terraform. Le fichier backend Azure d'exemple montre un stockage d'état distant avec authentification Microsoft Entra. Le playbook Ansible `infra/ansible/site.yml` configure un inventaire Linux fourni par l'opérateur; les nœuds managés d'AKS ne sont pas administrés directement par Ansible.
### Secrets et limites

`k8s/base/workloads.yaml` utilise PostgreSQL avec stockage PVC pour une démonstration. Pour une production réelle, remplace-le par une base managée avec sauvegardes, haute disponibilité et secrets via Azure Key Vault/External Secrets. Le monitor inclut trois règles d'alerte CPU, mémoire et indisponibilité; la notification email/Slack doit être configurée dans Alertmanager avant qu'une alerte puisse contacter quelqu'un. Les manifests de monitoring démontrent Prometheus/Grafana/Alertmanager; ils ne garantissent pas à eux seuls les objectifs 99,5 % et 300 ms: il faut mesurer une charge réelle et tester au moins trois alertes en démo.

### Ansible et validation

Copier `infra/ansible/inventory.ini.example` vers `infra/ansible/inventory.ini`, renseigner les hôtes Linux auxquels tu as accès, puis lancer `ansible-playbook infra/ansible/site.yml`. Le pipeline fournit les validations et les rapports de tests; les déploiements cloud ne s'exécutent qu'après configuration des secrets et du cluster.

### Branches et livrables de soutenance

Utiliser `main` pour la version de production et `develop` pour la recette; les pull requests vers ces branches lancent les contrôles. Activer la protection des branches dans GitHub pour exiger une PR et le job `validate`. Pour la présentation, garder des commits personnels réguliers, montrer un build réussi, le déploiement recette, l'approbation de production, un rollback, les tableaux Grafana et trois alertes testées. Ajouter ensuite captures d'écran et résultats observés au rapport final.
