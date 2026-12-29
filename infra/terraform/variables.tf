variable "aws_region" {
  description = "AWS region for the student cluster."
  type        = string
  default     = "eu-west-1"
}

variable "cluster_name" {
  type    = string
  default = "marketsense-devops"
}

variable "node_instance_type" {
  description = "Choose an affordable instance supported by the selected region."
  type        = string
  default     = "t3.small"
}

variable "cluster_admin_cidrs" {
  description = "Public IP CIDRs allowed to reach the EKS Kubernetes API, for example [\"198.51.100.10/32\"]."
  type        = list(string)
}
