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

La chaîne est préparée avec GitHub Actions, GHCR, Docker, Terraform, Ansible et Kubernetes. Les pushes/MR lancent build et tests; les pushes construisent des images taguées par SHA, les scannent avec Trivy et les publient dans GHCR. Les déploiements Kubernetes restent désactivés par défaut: activer la variable GitHub `DEPLOY_STAGING=true` sur `develop` ou `DEPLOY_PRODUCTION=true` sur `main` après avoir configuré les secrets et l'accès au cluster. La production peut aussi demander une approbation via la protection de l'environnement GitHub `production`. Le rollback automatique est lancé si le rollout de production échoue.

### Démarrage local

```powershell
docker compose up -d --build
```

### Cloud AWS et Kubernetes

1. Installer Terraform, AWS CLI, kubectl et Ansible; configurer l'accès AWS avec un profil local. Ne mets jamais de clé AWS dans Git.
2. Dans `infra/terraform`, passe ton CIDR public (IP/32) autorisé à joindre l'API Kubernetes : `terraform plan -var='cluster_admin_cidrs=["TON_IP/32"]'`, puis `terraform apply` avec la même variable. Le cluster EKS créé est payant (notamment les nœuds et le NAT); `terraform destroy` supprime les ressources et les données associées.
3. Configurer kubectl avec la commande affichée par Terraform. Créer les namespaces `development`, `staging` et `production` avec les overlays dans `k8s/overlays`.
4. Les déploiements demandent un Ingress NGINX, une classe de stockage CSI, `metrics-server`, un nom DNS et un certificat TLS. Remplacer `marketsense.example.com` dans l'Ingress et `WEB_ORIGIN` par ton domaine.
5. Dans GitHub, rendre les paquets GHCR publics ou configurer un `imagePullSecret` dans chaque namespace. Ajouter les secrets d'environnement `KUBECONFIG` (base64 du kubeconfig), `DB_PASSWORD`, `JWT_SECRET`, `AI_INTERNAL_TOKEN` et `GRAFANA_ADMIN_PASSWORD`. `GEMINI_API_KEY` est facultatif. Après avoir validé le cluster et les secrets, ajouter la variable de dépôt `DEPLOY_STAGING=true` ou `DEPLOY_PRODUCTION=true` selon l'environnement à activer. Protéger l'environnement `production` par approbation manuelle.
6. L'overlay de chaque namespace déploie l'application, PostgreSQL avec PVC, HPA, Prometheus, Grafana et Alertmanager. Les secrets sont injectés par GitHub Actions et ne sont pas stockés dans les manifests.

L'infrastructure EKS est décrite par Terraform. L'état Terraform local est le défaut; pour un état distant verrouillé, créer d'abord un bucket S3 privé avec versioning, copier `infra/terraform/backend.tf.example` vers `backend.tf`, puis faire `terraform init`. Le playbook Ansible `infra/ansible/site.yml` configure un inventaire Linux fourni par l'opérateur; les nœuds managés d'EKS sont privés et ne sont pas administrés directement par Ansible. Pour une exécution Ansible réelle, il faut un inventaire accessible depuis un hôte dans le VPC.

### Secrets et limites

`k8s/base/workloads.yaml` utilise PostgreSQL avec stockage PVC pour une démonstration. Pour une production réelle, remplace-le par une base managée avec sauvegardes, haute disponibilité et secrets via AWS Secrets Manager/External Secrets. Le monitor inclut trois règles d'alerte CPU, mémoire et indisponibilité; la notification email/Slack doit être configurée dans Alertmanager avant qu'une alerte puisse contacter quelqu'un. Les manifests de monitoring démontrent Prometheus/Grafana/Alertmanager; ils ne garantissent pas à eux seuls les objectifs 99,5 % et 300 ms: il faut mesurer une charge réelle et tester au moins trois alertes en démo.

### Ansible et validation

Copier `infra/ansible/inventory.ini.example` vers `infra/ansible/inventory.ini`, renseigner les hôtes Linux auxquels tu as accès, puis lancer `ansible-playbook infra/ansible/site.yml`. Le pipeline fournit les validations et les rapports de tests; les déploiements cloud ne s'exécutent qu'après configuration des secrets et du cluster.

### Branches et livrables de soutenance

Utiliser `main` pour la version de production et `develop` pour la recette; les pull requests vers ces branches lancent les contrôles. Activer la protection des branches dans GitHub pour exiger une PR et le job `validate`. Pour la présentation, garder des commits personnels réguliers, montrer un build réussi, le déploiement recette, l'approbation de production, un rollback, les tableaux Grafana et trois alertes testées. Ajouter ensuite captures d'écran et résultats observés au rapport final.
