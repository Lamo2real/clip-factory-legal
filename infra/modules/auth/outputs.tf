# The owner's Cognito id (sub): Terraform writes it into the TENANT/OWNER item so the app knows who the owner is,
# with no email anywhere in the repo or a plan log. Sensitive, so the public plan log never prints it.
output "owner_sub" {
  value     = aws_cognito_user.owner.sub
  sensitive = true
}

output "user_pool_id" { value = aws_cognito_user_pool.this.id }
output "user_pool_arn" { value = aws_cognito_user_pool.this.arn }
output "user_pool_client_id" { value = aws_cognito_user_pool_client.web.id }

# The JWT issuer the HTTP API trusts.
output "issuer" { value = "https://${aws_cognito_user_pool.this.endpoint}" }
