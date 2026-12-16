use moonlight_common::{
    crypto::rustcrypto::RustCryptoBackend,
    stream::{
        AesIv, AesKey, SunshineEncryption,
        proto::audio::{
            depayloader::{AudioDepayloader, AudioDepayloaderConfig},
            payloader::{AudioPayloader, AudioPayloaderConfig},
        },
    },
};
use std::{sync::Arc, time::Duration};

const CYCLE: u32 = 1 << 16;

// Exercise the real encrypted Moonlight packet and parity paths, with no network,
// sound device or wall clock. Each frame identifies its cycle and sequence.
fn simulate(cycles: u32, disorder: bool) {
    let key = AesKey([42; 16]);
    let iv = AesIv(100);
    let mut tx = AudioPayloader::new(
        AudioPayloaderConfig {
            encryption: Some((key, iv)),
            fec: true,
            frame_len: 320,
        },
        Arc::new(RustCryptoBackend),
    );
    let mut rx = AudioDepayloader::new(
        AudioDepayloaderConfig {
            encryption: Some(SunshineEncryption {
                aes_key: key,
                aes_iv: iv,
            }),
            fec: true,
        },
        Arc::new(RustCryptoBackend),
    );
    let mut received = 0u32;
    let mut delayed = vec![];
    let frames = cycles * CYCLE + 8;
    for index in 0..frames {
        let stamp = Duration::from_millis(index as u64 * 5);
        let mut frame = [0; 320];
        frame[..4].copy_from_slice(&index.to_le_bytes());
        tx.push_frame(stamp, &frame).unwrap();
        let mut packets = std::iter::from_fn(|| tx.poll_packet()).collect::<Vec<_>>();
        if disorder {
            match index % CYCLE {
                // Hold back the final block's last packet and both parity packets.
                65535 => {
                    delayed = packets;
                    continue;
                }
                0 if index > 0 => packets.append(&mut delayed),
                // Lose one data packet in the new block. FEC must restore it.
                1 => continue,
                _ => {}
            }
        }
        for packet in packets {
            rx.handle_packet(&packet).unwrap();
            while let Some(sample) = rx.poll_frame().unwrap() {
                assert_eq!(
                    sample.timestamp,
                    Duration::from_millis(received as u64 * 5),
                    "stale or missing audio at frame {received}"
                );
                assert_eq!(sample.buffer[..4], received.to_le_bytes());
                received += 1;
            }
        }
        assert!(
            received + 8 > index,
            "audio stalled at {index}, received {received}"
        );
    }
    assert_eq!(frames, received);
}

#[test]
fn continuous_stream() {
    simulate(13, false);
}

#[test]
fn reorder_and_recover_around_zero() {
    simulate(3, true);
}
