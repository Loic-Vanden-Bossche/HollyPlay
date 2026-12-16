# Same Moonlight Web and protocol revisions as the stock 3.0.2 image.
FROM rust:1.99.0-bookworm@sha256:114c7a4425406451c2866b6aafe69fe29b1b298832db1277d411ac73c82d04d6 AS build
ADD --checksum=sha256:5506e7da055e4d89161a80c76f88237180801fea87dc1baa180f14de83c5a248 https://codeload.github.com/MrCreativ3001/moonlight-web-stream/tar.gz/cb3de8864b12b43f7904967e64c24392a7fc44f2 /web.tgz
ADD --checksum=sha256:bb18a0fbcf1feac8d2e3e1b486b24b624c3998e0ff02ff5d66766d61a0974e95 https://codeload.github.com/MrCreativ3001/moonlight-common-rust/tar.gz/62bf8579166fd2e934b23924b2765114ab5c18e6 /lib.tgz
WORKDIR /web
RUN mkdir /libmoon && tar -xzf /lib.tgz -C /libmoon --strip-components=1 && tar -xzf /web.tgz --strip-components=1 && \
    sed -i '/^moonlight-common = /s|git = .*features =|path = "../libmoon", features =|' Cargo.toml && \
    sed -i '/^source = "git+https:\/\/github.com\/MrCreativ3001\/moonlight-common-rust.git/d' Cargo.lock
ENV CARGO_BUILD_JOBS=10
COPY audio-rollover.patch /audio.patch
RUN sed -i 's/\r$//' /libmoon/src/stream/proto/audio/depayloader.rs /audio.patch && git -C /libmoon apply /audio.patch
COPY audio_rollover.rs tests/audio_rollover.rs
# Force the patched crate to rebuild even if the build cache has a stock binary.
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/web/target \
    cargo clean --release -p moonlight-common && \
    cargo test --locked --release --test audio_rollover && \
    cargo build --locked --release && \
    install -m 755 target/release/web-server /web-server

FROM docker.io/mrcreativ3001/moonlight-web-stream@sha256:dc28764df05bae8c365f694a36b5b02806859eac0cac0869b6b3e8d760e41349
COPY --from=build --chown=999:999 /web-server /moonlight-web/web-server
