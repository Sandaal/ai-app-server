# The nine Prime Health apps on top of the AI App Server image. The agent mesh
# needs v4.0 or later.
ARG AIAPP_IMAGE=ghcr.io/sandaal/aiapp-server:4.0
FROM ${AIAPP_IMAGE}
COPY --chown=10001:10001 prime-core/ /apps/prime-core/
COPY --chown=10001:10001 customer-care/ /apps/customer-care/
COPY --chown=10001:10001 fulfillment/ /apps/fulfillment/
COPY --chown=10001:10001 prior-auth/ /apps/prior-auth/
COPY --chown=10001:10001 claims/ /apps/claims/
COPY --chown=10001:10001 quality/ /apps/quality/
COPY --chown=10001:10001 supply-chain/ /apps/supply-chain/
COPY --chown=10001:10001 privacy/ /apps/privacy/
COPY --chown=10001:10001 coordinator/ /apps/coordinator/
COPY azure/gateway.yaml /etc/aiapp/gateway.yaml
CMD ["serve", "--addr", "0.0.0.0:8080", "--gateway", "/etc/aiapp/gateway.yaml"]
