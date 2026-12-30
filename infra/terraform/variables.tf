variable "azure_subscription_id" {
  description = "Azure subscription ID used by Terraform."
  type        = string
}

variable "azure_location" {
  description = "Azure region for the AKS cluster."
  type        = string
  default     = "westeurope"
}

variable "resource_group_name" {
  type    = string
  default = "rg-marketsense-devops"
}

variable "cluster_name" {
  type    = string
  default = "aks-marketsense-devops"
}

variable "node_vm_size" {
  description = "AKS system node VM; the Azure for Students subscription may need a quota increase."
  type        = string
  default     = "Standard_D2as_v5"
}

variable "node_count" {
  type    = number
  default = 1
}
