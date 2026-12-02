# Production deployment

Use the Kubernetes manifests in `infrastructure/kubernetes/`. Copy `secret.example.yaml` to a secret that is not committed, and fill it from the environment's secret store.

Set `DB_SYNCHRONIZE=false`. Apply a reviewed schema before starting the API. Terminate TLS at the ingress. Do not publish the MLLP Service on a public load balancer. Keep Prometheus `/metrics` on an internal network.

Images referenced by the manifests are `ghcr.io/pruds1/fhir-r4-api:latest` and `ghcr.io/pruds1/fhir-r4-dashboard:latest`. Build them from the Dockerfiles and push them with your own registry path before applying the manifests. Those image tags were not published by this workspace.

`kubectl apply -f infrastructure/kubernetes/` validates on a cluster. Manifests were not applied here because this machine does not have a cluster client in use for this delivery.
