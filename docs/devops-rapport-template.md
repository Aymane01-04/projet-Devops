# Rapport DevOps EMSI - MarketSense AI

> Remplis ce rapport avec tes propres captures et mesures obtenues pendant la démonstration. Ne présente pas les valeurs cibles comme des résultats mesurés.

## 1. Contexte et architecture

MarketSense contient une interface React, une API NestJS, un service IA FastAPI et PostgreSQL. Les images Docker sont construites dans GitHub Actions, publiées dans GHCR et déployées dans Kubernetes.

```mermaid
flowchart LR
  Dev[GitHub push / PR] --> CI[GitHub Actions: build, tests, quality, security]
  CI --> Registry[GHCR images versionnées par SHA]
  Registry --> Stage[Namespace recette]
  Stage --> Approval[Approbation environnement GitHub]
  Approval --> Prod[Namespace production]
  Terraform[Terraform: Azure Resource Group, AKS, node pool] --> Stage
  Terraform --> Prod
  Stage --> Metrics[Prometheus, Grafana, Alertmanager]
  Prod --> Metrics
```

## 2. Choix techniques

| Domaine | Choix | Raison |
| --- | --- | --- |
| Gestion du code | GitHub | Dépôt, pull requests et Actions |
| CI/CD | GitHub Actions | Pipelines versionnés dans le dépôt |
| Conteneurs | Docker / GHCR | Images taguées par commit |
| Orchestration | Azure Kubernetes Service (AKS) | Déploiements, services, ingress, HPA |
| IaC | Terraform + Ansible | Création du cluster et configuration d'hôtes |
| Monitoring | Prometheus + Grafana + Alertmanager | Collecte, visualisation et règles d'alerte |

## 3. Pipeline et sécurité

- Résultat build/tests API : [ajouter URL et capture]
- Résultat tests interface et service IA : [ajouter URL et capture]
- Image taguée par SHA : [ajouter tag et capture GHCR]
- Résultat Trivy (images et secrets) : [ajouter rapport]
- Contrôle SonarQube, si configuré : [ajouter rapport]
- Approbation de production : [ajouter capture]
- Test rollback et durée mesurée : [ajouter commande, capture et temps]

## 4. Infrastructure et déploiement

- Version Terraform, région et ressources : [compléter]
- Commandes `terraform plan` et `terraform apply` : [résumer]
- Ansible inventory et playbook : [résumer]
- URLs recette et production : [compléter]
- Stratégie de stockage et sauvegarde PostgreSQL : [compléter]

## 5. Monitoring et résultats

| Indicateur/alerte | Cible du cahier | Mesure réelle | Preuve |
| --- | --- | --- | --- |
| Disponibilité | 99,5 % | [mesure] | [capture] |
| Temps de réponse | < 300 ms | [mesure] | [capture] |
| Détection | < 5 min | [mesure] | [capture] |
| Service indisponible | Testé | [résultat] | [capture] |
| CPU élevé | Testé | [résultat] | [capture] |
| Mémoire élevée | Testé | [résultat] | [capture] |

## 6. Limites et améliorations

Documenter les choix non adaptés à une production réelle, les coûts observés, les risques et les prochaines améliorations.
