#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "whisper.h"

// Only plain types cross this ABI, so whisper_full_params is never mirrored in Rust.
#define NODAW_WHISPER_ABI 1

typedef int (*nodaw_should_cancel)(void *user);
typedef void (*nodaw_on_progress)(void *user, int percent);

typedef struct {
    nodaw_should_cancel should_cancel;
    nodaw_on_progress on_progress;
    void *user;
} nodaw_callbacks;

static void quiet_log(enum ggml_log_level level, const char *text, void *user) {
    (void)level;
    (void)text;
    (void)user;
}

static void write_error(char *error, size_t length, const char *message) {
    if (error != NULL && length > 0) {
        snprintf(error, length, "%s", message);
    }
}

static bool abort_requested(void *data) {
    nodaw_callbacks *callbacks = (nodaw_callbacks *)data;

    return callbacks->should_cancel != NULL && callbacks->should_cancel(callbacks->user) != 0;
}

static void progress(struct whisper_context *ctx, struct whisper_state *state, int percent, void *data) {
    (void)ctx;
    (void)state;
    nodaw_callbacks *callbacks = (nodaw_callbacks *)data;

    if (callbacks->on_progress != NULL) {
        callbacks->on_progress(callbacks->user, percent);
    }
}

uint32_t nodaw_whisper_abi_version(void) {
    return NODAW_WHISPER_ABI;
}

void *nodaw_whisper_load(const char *model_path, char *error, size_t error_length) {
    whisper_log_set(quiet_log, NULL);

    struct whisper_context_params params = whisper_context_default_params();
    params.use_gpu = false;
    params.flash_attn = false;

    struct whisper_context *ctx = whisper_init_from_file_with_params(model_path, params);

    if (ctx == NULL) {
        write_error(error, error_length, "cannot load the Whisper model");
    }

    return ctx;
}

void nodaw_whisper_free(void *ctx) {
    if (ctx != NULL) {
        whisper_free((struct whisper_context *)ctx);
    }
}

/* 16 kHz mono samples; one context transcribes one request at a time. Returns 0, 1 when canceled, -1 on error. */
int nodaw_whisper_transcribe(
    void *ctx,
    const float *samples,
    int sample_count,
    const char *language,
    int threads,
    nodaw_should_cancel should_cancel,
    nodaw_on_progress on_progress,
    void *user,
    char *error,
    size_t error_length) {
    nodaw_callbacks callbacks = {should_cancel, on_progress, user};
    struct whisper_full_params params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);

    params.n_threads = threads > 0 ? threads : 1;
    params.translate = false;
    params.no_context = true;
    params.language = language;
    params.detect_language = false;
    params.print_special = false;
    params.print_progress = false;
    params.print_realtime = false;
    params.print_timestamps = false;
    params.suppress_blank = true;
    params.suppress_nst = true;
    params.progress_callback = progress;
    params.progress_callback_user_data = &callbacks;
    params.abort_callback = abort_requested;
    params.abort_callback_user_data = &callbacks;

    int status = whisper_full((struct whisper_context *)ctx, params, samples, sample_count);

    if (abort_requested(&callbacks)) {
        return 1;
    }

    if (status != 0) {
        write_error(error, error_length, "Whisper could not transcribe the audio");

        return -1;
    }

    return 0;
}

int nodaw_whisper_segment_count(void *ctx) {
    return whisper_full_n_segments((struct whisper_context *)ctx);
}

int64_t nodaw_whisper_segment_start_ms(void *ctx, int segment) {
    return whisper_full_get_segment_t0((struct whisper_context *)ctx, segment) * 10;
}

int64_t nodaw_whisper_segment_end_ms(void *ctx, int segment) {
    return whisper_full_get_segment_t1((struct whisper_context *)ctx, segment) * 10;
}

/* UTF-8 text owned by the context until the next call. */
const char *nodaw_whisper_segment_text(void *ctx, int segment) {
    return whisper_full_get_segment_text((struct whisper_context *)ctx, segment);
}

float nodaw_whisper_segment_confidence(void *ctx, int segment) {
    struct whisper_context *context = (struct whisper_context *)ctx;
    int tokens = whisper_full_n_tokens(context, segment);
    float sum = 0.0f;
    int counted = 0;

    for (int token = 0; token < tokens; token++) {
        if (whisper_full_get_token_id(context, segment, token) >= whisper_token_eot(context)) {
            continue;
        }

        sum += whisper_full_get_token_p(context, segment, token);
        counted++;
    }

    return counted > 0 ? sum / (float)counted : 0.0f;
}

float nodaw_whisper_segment_no_speech(void *ctx, int segment) {
    return whisper_full_get_segment_no_speech_prob((struct whisper_context *)ctx, segment);
}

const char *nodaw_whisper_language(void *ctx) {
    return whisper_lang_str(whisper_full_lang_id((struct whisper_context *)ctx));
}
