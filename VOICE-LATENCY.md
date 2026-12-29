# Voice turn timing

Run `npm test -- src/chat/voice-latency.test.ts --silent=false`. The fixture uses real timers and synthetic recognition, model, Aries and playback events. It records the first call to Audio.play(). It cannot measure speaker output, upstream moderation, network jitter or cold starts.

| Interval (ms) | Main 551b275 | Streaming |
| --- | ---: | ---: |
| Simulated end of speech to transcript submission | 1726 | 977 |
| Submission to first text delta | 301 | 303 |
| First delta to playback request | 2380 | 493 |
| End to playback request | 4406 | 1774 |

Single runs rounded independently. The recognizer final arrives after 120 ms. Submission includes endpoint detection. The model waits 300 ms, completes a phrase 200 ms later and delays the tail another 1900 ms. Synthesis takes 250 ms. The old path waited for that tail. The regression asserts playback before completion and interruption during generation. For a baseline run on main, omit the new interruption and streaming assertions and the prefetch test.

Voice uses the selected chat model. Apollo checks cumulative output before releasing each batch, with up to four intermediate checks. Each synthesized clip counts against existing speech limits. There is one clip of lookahead and no automatic provider retry. Private replies retain local speech restrictions.

No new migration or service. See PROVIDERS.md for the existing Apollo requirements including migration 015. The former text verification flag has no effect. The health response reports configuration, not live inference or available capacity.

For live validation, use an authorized account on a phone and desktop, and measure actual end of speech, final recognition, first visible delta and first audible sound on a synchronized recording. Repeat warm and cold, interrupt mid-phrase, test a hesitant pause, a long answer and a blocked autoplay prompt. Confirm one saved turn per utterance and no queued audio after exit.
