output "public_ip" {
  description = "Point your domain's A record here."
  value       = aws_lightsail_static_ip.app.ip_address
}

output "ssh" {
  value = "ssh ubuntu@${aws_lightsail_static_ip.app.ip_address}"
}
