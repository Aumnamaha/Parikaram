# Stage 1: Build Frontend + Rust Tauri Binary
FROM node:22-bookworm-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl build-essential pkg-config libssl-dev \
    libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
    librsvg2-dev patchelf ca-certificates && \
    rm -rf /var/lib/apt/lists/*

# Install Rust toolchain
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
ENV PATH="/root/.cargo/bin:${PATH}"

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .

# Build the Linux Tauri release binary (skip .deb/.AppImage packaging inside container)
RUN npx tauri build --no-bundle

# Stage 2: Slim Debian Runtime
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    libwebkit2gtk-4.1-0 libgtk-3-0 libayatana-appindicator3-1 \
    ca-certificates fonts-inter && \
    rm -rf /var/lib/apt/lists/*

# Copy the compiled Tauri binary (replace 'parikaram' if your Cargo.toml package name differs)
COPY --from=builder /app/src-tauri/target/release/parikaram /usr/local/bin/parikaram

ENV WEBKIT_DISABLE_DMABUF_RENDERER=1
CMD ["parikaram"]