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
  description = "Small node VM; confirm availability and subscription quota in the selected region."
  type        = string
  default     = "Standard_B2s"
}

variable "node_count" {
  type    = number
  default = 1
}
