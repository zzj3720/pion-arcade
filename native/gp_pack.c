/* Pion Arcade native asset/ZIP/APK reader + dynamic pack installer + POSIX IO.
 * Works identically on macOS (loose dir or ZIP) and Android (sourceDir APK).
 * Lookup priority: data_dir/override/ > data_dir/installed/ > assets_dir/ > APK ZIP.
 */
#include <ctype.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include <zlib.h>

#ifndef GP_NO_PION_RT
extern void *pion_scope_begin(void);
extern void pion_scope_spawn(void *scope, void (*fn)(void *env), void *env);

void gp_spawn_detached(void (*fn)(void *)) {
  static void *s_bg_scope = NULL;
  if (!fn) return;
  if (!s_bg_scope) s_bg_scope = pion_scope_begin();
  pion_scope_spawn(s_bg_scope, fn, NULL);
}
#else
void gp_spawn_detached(void (*fn)(void *)) { (void)fn; }
#endif

typedef struct {
  char *name;
  uint32_t name_len;
  uint16_t method;
  uint32_t comp_size;
  uint32_t uncomp_size;
  uint32_t local_hdr_off;
} GpZipEntry;

static int g_zip_fd = -1;
static GpZipEntry *g_entries = NULL;
static size_t g_entry_count = 0;
static char *g_assets_dir = NULL;
static char *g_assets_prefix = NULL;
static char *g_data_dir = NULL;
static int g_inited = 0;

static uint16_t rd16(const uint8_t *p) {
  return (uint16_t)p[0] | ((uint16_t)p[1] << 8);
}

static uint32_t rd32(const uint8_t *p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static int pread_exact(int fd, uint8_t *buf, size_t len, off_t off) {
  size_t got = 0;
  while (got < len) {
    ssize_t n = pread(fd, buf + got, len - got, off + (off_t)got);
    if (n < 0) {
      if (errno == EINTR) continue;
      return -1;
    }
    if (n == 0) return -1;
    got += (size_t)n;
  }
  return 0;
}

static int entry_cmp(const void *a, const void *b) {
  const GpZipEntry *ea = (const GpZipEntry *)a;
  const GpZipEntry *eb = (const GpZipEntry *)b;
  return strcmp(ea->name, eb->name);
}

static char *dup_range(const char *s, int64_t len) {
  if (!s || len < 0) len = 0;
  char *out = (char *)malloc((size_t)len + 1);
  if (!out) return NULL;
  if (len > 0) memcpy(out, s, (size_t)len);
  out[len] = '\0';
  return out;
}

static int is_valid_slug(const char *s) {
  if (!s || !s[0]) return 0;
  size_t n = strlen(s);
  if (n > 64) return 0;
  for (size_t i = 0; i < n; i++) {
    unsigned char c = (unsigned char)s[i];
    if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '_')) {
      return 0;
    }
  }
  return 1;
}

static void free_zip_table(GpZipEntry *entries, size_t count) {
  if (entries) {
    for (size_t i = 0; i < count; i++) {
      free(entries[i].name);
    }
    free(entries);
  }
}

static void free_zip_index(void) {
  free_zip_table(g_entries, g_entry_count);
  g_entries = NULL;
  g_entry_count = 0;
  if (g_zip_fd >= 0) {
    close(g_zip_fd);
    g_zip_fd = -1;
  }
}

static int parse_zip_fd(const char *zip_path, const char *prefix, int *out_fd, GpZipEntry **out_entries, size_t *out_count) {
  *out_fd = -1;
  *out_entries = NULL;
  *out_count = 0;
  int fd = open(zip_path, O_RDONLY);
  if (fd < 0) return -1;
  struct stat st;
  if (fstat(fd, &st) != 0 || st.st_size < 22) {
    close(fd);
    return -1;
  }
  off_t file_size = st.st_size;
  size_t search_len = (size_t)(file_size < 65557 ? file_size : 65557);
  uint8_t *tail = (uint8_t *)malloc(search_len);
  if (!tail) {
    close(fd);
    return -1;
  }
  if (pread_exact(fd, tail, search_len, file_size - (off_t)search_len) != 0) {
    free(tail);
    close(fd);
    return -1;
  }
  ssize_t eocd_pos = -1;
  for (ssize_t i = (ssize_t)search_len - 22; i >= 0; i--) {
    if (rd32(tail + i) == 0x06054b50u) {
      eocd_pos = i;
      break;
    }
  }
  if (eocd_pos < 0) {
    free(tail);
    close(fd);
    return -1;
  }
  uint32_t cd_count = rd16(tail + eocd_pos + 10);
  uint32_t cd_size = rd32(tail + eocd_pos + 12);
  uint32_t cd_off = rd32(tail + eocd_pos + 16);
  free(tail);

  if (cd_size == 0 || (off_t)cd_off + (off_t)cd_size > file_size) {
    close(fd);
    return -1;
  }
  uint8_t *cd = (uint8_t *)malloc(cd_size);
  if (!cd) {
    close(fd);
    return -1;
  }
  if (pread_exact(fd, cd, cd_size, (off_t)cd_off) != 0) {
    free(cd);
    close(fd);
    return -1;
  }
  size_t pfx_len = (prefix && prefix[0]) ? strlen(prefix) : 0;
  GpZipEntry *arr = (GpZipEntry *)calloc(cd_count > 0 ? cd_count : 1, sizeof(GpZipEntry));
  if (!arr) {
    free(cd);
    close(fd);
    return -1;
  }
  size_t out_n = 0;
  size_t pos = 0;
  while (pos + 46 <= cd_size) {
    if (rd32(cd + pos) != 0x02014b50u) break;
    uint16_t method = rd16(cd + pos + 10);
    uint32_t comp_size = rd32(cd + pos + 20);
    uint32_t uncomp_size = rd32(cd + pos + 24);
    uint16_t name_len = rd16(cd + pos + 28);
    uint16_t extra_len = rd16(cd + pos + 30);
    uint16_t comment_len = rd16(cd + pos + 32);
    uint32_t local_off = rd32(cd + pos + 42);
    if (pos + 46 + name_len > cd_size) break;
    const char *nm = (const char *)(cd + pos + 46);
    if (name_len > 0 && nm[name_len - 1] != '/') {
      int match = 1;
      size_t strip = 0;
      if (pfx_len > 0) {
        if (name_len > pfx_len + 1 && memcmp(nm, prefix, pfx_len) == 0 && nm[pfx_len] == '/') {
          strip = pfx_len + 1;
        } else {
          match = 0;
        }
      }
      if (match && (method == 0 || method == 8)) {
        size_t slen = (size_t)name_len - strip;
        char *s = (char *)malloc(slen + 1);
        if (s) {
          memcpy(s, nm + strip, slen);
          s[slen] = '\0';
          arr[out_n].name = s;
          arr[out_n].name_len = (uint32_t)slen;
          arr[out_n].method = method;
          arr[out_n].comp_size = comp_size;
          arr[out_n].uncomp_size = uncomp_size;
          arr[out_n].local_hdr_off = local_off;
          out_n++;
        }
      }
    }
    pos += 46 + name_len + extra_len + comment_len;
  }
  free(cd);
  *out_fd = fd;
  *out_entries = arr;
  *out_count = out_n;
  return 0;
}

static int open_zip_index(const char *zip_path, const char *prefix) {
  int fd = -1;
  GpZipEntry *arr = NULL;
  size_t out_n = 0;
  if (parse_zip_fd(zip_path, prefix, &fd, &arr, &out_n) != 0) return -1;
  if (out_n > 1) {
    qsort(arr, out_n, sizeof(GpZipEntry), entry_cmp);
  }
  g_zip_fd = fd;
  g_entries = arr;
  g_entry_count = out_n;
  return 0;
}

static const GpZipEntry *find_entry(const char *rel_path) {
  if (!g_entries || g_entry_count == 0 || !rel_path) return NULL;
  size_t lo = 0, hi = g_entry_count;
  while (lo < hi) {
    size_t mid = lo + (hi - lo) / 2;
    int c = strcmp(g_entries[mid].name, rel_path);
    if (c == 0) return &g_entries[mid];
    if (c < 0) lo = mid + 1;
    else hi = mid;
  }
  return NULL;
}

static uint8_t *read_zip_entry_fd(int fd, const GpZipEntry *e, size_t *out_len) {
  *out_len = 0;
  if (fd < 0 || !e) return NULL;
  uint8_t lhdr[30];
  if (pread_exact(fd, lhdr, 30, (off_t)e->local_hdr_off) != 0) return NULL;
  if (rd32(lhdr) != 0x04034b50u) return NULL;
  uint16_t name_len = rd16(lhdr + 26);
  uint16_t extra_len = rd16(lhdr + 28);
  off_t data_off = (off_t)e->local_hdr_off + 30 + (off_t)name_len + (off_t)extra_len;
  if (e->method == 0) {
    uint8_t *buf = (uint8_t *)malloc(e->uncomp_size > 0 ? e->uncomp_size : 1);
    if (!buf) return NULL;
    if (e->uncomp_size > 0 && pread_exact(fd, buf, e->uncomp_size, data_off) != 0) {
      free(buf);
      return NULL;
    }
    *out_len = e->uncomp_size;
    return buf;
  }
  if (e->method == 8) {
    uint8_t *comp = (uint8_t *)malloc(e->comp_size > 0 ? e->comp_size : 1);
    if (!comp) return NULL;
    if (e->comp_size > 0 && pread_exact(fd, comp, e->comp_size, data_off) != 0) {
      free(comp);
      return NULL;
    }
    size_t ulen = e->uncomp_size;
    uint8_t *out = (uint8_t *)malloc(ulen > 0 ? ulen : 1);
    if (!out) {
      free(comp);
      return NULL;
    }
    z_stream strm;
    memset(&strm, 0, sizeof(strm));
    strm.next_in = comp;
    strm.avail_in = e->comp_size;
    strm.next_out = out;
    strm.avail_out = (uInt)ulen;
    if (inflateInit2(&strm, -MAX_WBITS) != Z_OK) {
      free(comp);
      free(out);
      return NULL;
    }
    int rc = inflate(&strm, Z_FINISH);
    inflateEnd(&strm);
    free(comp);
    if (rc != Z_STREAM_END && !(rc == Z_OK && strm.total_out == ulen)) {
      free(out);
      return NULL;
    }
    *out_len = (size_t)strm.total_out;
    return out;
  }
  return NULL;
}

static uint8_t *read_zip_entry(const GpZipEntry *e, size_t *out_len) {
  return read_zip_entry_fd(g_zip_fd, e, out_len);
}

static int mkdir_p_c(const char *path) {
  if (!path || !path[0]) return -1;
  char *tmp = strdup(path);
  if (!tmp) return -1;
  size_t len = strlen(tmp);
  if (len > 1 && tmp[len - 1] == '/') tmp[len - 1] = '\0';
  for (char *p = tmp + 1; *p; p++) {
    if (*p == '/') {
      *p = '\0';
      if (mkdir(tmp, 0755) != 0 && errno != EEXIST) {
        free(tmp);
        return -1;
      }
      *p = '/';
    }
  }
  int rc = (mkdir(tmp, 0755) == 0 || errno == EEXIST) ? 0 : -1;
  free(tmp);
  return rc;
}

static int rm_rf_c(const char *path) {
  struct stat st;
  if (lstat(path, &st) != 0) return (errno == ENOENT) ? 0 : -1;
  if (!S_ISDIR(st.st_mode)) {
    return unlink(path);
  }
  DIR *dir = opendir(path);
  if (!dir) return -1;
  struct dirent *ent;
  while ((ent = readdir(dir)) != NULL) {
    if (strcmp(ent->d_name, ".") == 0 || strcmp(ent->d_name, "..") == 0) continue;
    char child[2048];
    if (snprintf(child, sizeof(child), "%s/%s", path, ent->d_name) >= (int)sizeof(child)) {
      closedir(dir);
      return -1;
    }
    if (rm_rf_c(child) != 0) {
      closedir(dir);
      return -1;
    }
  }
  closedir(dir);
  return rmdir(path);
}

static uint8_t *read_file_c(const char *path, size_t *out_len) {
  *out_len = 0;
  int fd = open(path, O_RDONLY);
  if (fd < 0) return NULL;
  struct stat st;
  if (fstat(fd, &st) != 0 || !S_ISREG(st.st_mode)) {
    close(fd);
    return NULL;
  }
  size_t sz = (size_t)st.st_size;
  uint8_t *buf = (uint8_t *)malloc(sz > 0 ? sz : 1);
  if (!buf) {
    close(fd);
    return NULL;
  }
  if (sz > 0 && pread_exact(fd, buf, sz, 0) != 0) {
    free(buf);
    close(fd);
    return NULL;
  }
  close(fd);
  *out_len = sz;
  return buf;
}

static int write_file_atomic_c(const char *path, const uint8_t *data, size_t len) {
  char *slash = strrchr(path, '/');
  if (slash && slash != path) {
    char *dir = dup_range(path, slash - path);
    if (dir) {
      mkdir_p_c(dir);
      free(dir);
    }
  }
  size_t plen = strlen(path);
  char *tmp = (char *)malloc(plen + 8);
  if (!tmp) return -1;
  snprintf(tmp, plen + 8, "%s.tmp", path);
  int fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (fd < 0) {
    free(tmp);
    return -1;
  }
  size_t written = 0;
  while (written < len) {
    ssize_t n = write(fd, data + written, len - written);
    if (n < 0) {
      if (errno == EINTR) continue;
      close(fd);
      unlink(tmp);
      free(tmp);
      return -1;
    }
    written += (size_t)n;
  }
  fsync(fd);
  close(fd);
  if (rename(tmp, path) != 0) {
    unlink(tmp);
    free(tmp);
    return -1;
  }
  free(tmp);
  return 0;
}

static int write_file_direct_c(const char *path, const uint8_t *data, size_t len) {
  char *slash = strrchr(path, '/');
  if (slash && slash != path) {
    char *dir = dup_range(path, slash - path);
    if (dir) {
      mkdir_p_c(dir);
      free(dir);
    }
  }
  int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (fd < 0) return -1;
  size_t written = 0;
  while (written < len) {
    ssize_t n = write(fd, data + written, len - written);
    if (n < 0) {
      if (errno == EINTR) continue;
      close(fd);
      return -1;
    }
    written += (size_t)n;
  }
  close(fd);
  return 0;
}

/* Strip leading slashes and reject path traversal */
static int sanitize_rel(const char *in, char *out, size_t out_cap) {
  while (*in == '/') in++;
  if (!in[0]) return -1;
  size_t len = strlen(in);
  if (len + 1 > out_cap) return -1;
  if (strstr(in, "..") != NULL) return -1;
  if (strchr(in, '\\') != NULL) return -1;
  for (size_t i = 0; i < len; i++) {
    if ((unsigned char)in[i] < 0x20) return -1;
  }
  memcpy(out, in, len + 1);
  return 0;
}

/* Strict zip entry relative-path check (blocks zip-slip) */
static int is_safe_zip_rel(const char *in) {
  if (!in || !in[0] || in[0] == '/') return 0;
  if (strchr(in, '\\') != NULL) return 0;
  const char *p = in;
  while (*p) {
    if ((unsigned char)*p < 0x20) return 0;
    const char *slash = strchr(p, '/');
    size_t seg_len = slash ? (size_t)(slash - p) : strlen(p);
    if (seg_len == 2 && p[0] == '.' && p[1] == '.') return 0;
    if (!slash) break;
    p = slash + 1;
  }
  return 1;
}

/* ---- Pure-C FIPS 180-4 SHA-256 ---- */

static const uint32_t SHA256_K[64] = {
  0x428a2f98u,0x71374491u,0xb5c0fbcfu,0xe9b5dba5u,0x3956c25bu,0x59f111f1u,0x923f82a4u,0xab1c5ed5u,
  0xd807aa98u,0x12835b01u,0x243185beu,0x550c7dc3u,0x72be5d74u,0x80deb1feu,0x9bdc06a7u,0xc19bf174u,
  0xe49b69c1u,0xefbe4786u,0x0fc19dc6u,0x240ca1ccu,0x2de92c6fu,0x4a7484aau,0x5cb0a9dcu,0x76f988dau,
  0x983e5152u,0xa831c66du,0xb00327c8u,0xbf597fc7u,0xc6e00bf3u,0xd5a79147u,0x06ca6351u,0x14292967u,
  0x27b70a85u,0x2e1b2138u,0x4d2c6dfcu,0x53380d13u,0x650a7354u,0x766a0abbu,0x81c2c92eu,0x92722c85u,
  0xa2bfe8a1u,0xa81a664bu,0xc24b8b70u,0xc76c51a3u,0xd192e819u,0xd6990624u,0xf40e3585u,0x106aa070u,
  0x19a4c116u,0x1e376c08u,0x2748774cu,0x34b0bcb5u,0x391c0cb3u,0x4ed8aa4au,0x5b9cca4fu,0x682e6ff3u,
  0x748f82eeu,0x78a5636fu,0x84c87814u,0x8cc70208u,0x90befffau,0xa4506cebu,0xbef9a3f7u,0xc67178f2u
};

typedef struct {
  uint32_t state[8];
  uint64_t bitlen;
  uint8_t data[64];
  size_t datalen;
} GpSha256;

static uint32_t rotr32(uint32_t x, uint32_t n) { return (x >> n) | (x << (32u - n)); }

static void sha256_transform(GpSha256 *ctx, const uint8_t d[64]) {
  uint32_t w[64];
  for (int i = 0; i < 16; i++) {
    w[i] = ((uint32_t)d[i * 4] << 24) | ((uint32_t)d[i * 4 + 1] << 16) |
           ((uint32_t)d[i * 4 + 2] << 8) | (uint32_t)d[i * 4 + 3];
  }
  for (int i = 16; i < 64; i++) {
    uint32_t s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >> 3);
    uint32_t s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >> 10);
    w[i] = w[i - 16] + s0 + w[i - 7] + s1;
  }
  uint32_t a = ctx->state[0], b = ctx->state[1], c = ctx->state[2], d0 = ctx->state[3];
  uint32_t e = ctx->state[4], f = ctx->state[5], g = ctx->state[6], h = ctx->state[7];
  for (int i = 0; i < 64; i++) {
    uint32_t S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
    uint32_t ch = (e & f) ^ ((~e) & g);
    uint32_t t1 = h + S1 + ch + SHA256_K[i] + w[i];
    uint32_t S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
    uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
    uint32_t t2 = S0 + maj;
    h = g; g = f; f = e; e = d0 + t1;
    d0 = c; c = b; b = a; a = t1 + t2;
  }
  ctx->state[0] += a; ctx->state[1] += b; ctx->state[2] += c; ctx->state[3] += d0;
  ctx->state[4] += e; ctx->state[5] += f; ctx->state[6] += g; ctx->state[7] += h;
}

static void sha256_init(GpSha256 *ctx) {
  ctx->datalen = 0;
  ctx->bitlen = 0;
  ctx->state[0] = 0x6a09e667u; ctx->state[1] = 0xbb67ae85u;
  ctx->state[2] = 0x3c6ef372u; ctx->state[3] = 0xa54ff53au;
  ctx->state[4] = 0x510e527fu; ctx->state[5] = 0x9b05688cu;
  ctx->state[6] = 0x1f83d9abu; ctx->state[7] = 0x5be0cd19u;
}

static void sha256_update(GpSha256 *ctx, const uint8_t *data, size_t len) {
  for (size_t i = 0; i < len; i++) {
    ctx->data[ctx->datalen++] = data[i];
    if (ctx->datalen == 64) {
      sha256_transform(ctx, ctx->data);
      ctx->bitlen += 512;
      ctx->datalen = 0;
    }
  }
}

static void sha256_final(GpSha256 *ctx, uint8_t hash[32]) {
  size_t i = ctx->datalen;
  ctx->data[i++] = 0x80;
  if (i > 56) {
    while (i < 64) ctx->data[i++] = 0;
    sha256_transform(ctx, ctx->data);
    i = 0;
  }
  while (i < 56) ctx->data[i++] = 0;
  ctx->bitlen += (uint64_t)ctx->datalen * 8u;
  for (int b = 0; b < 8; b++) {
    ctx->data[63 - b] = (uint8_t)(ctx->bitlen >> (b * 8));
  }
  sha256_transform(ctx, ctx->data);
  for (int j = 0; j < 8; j++) {
    hash[j * 4]     = (uint8_t)(ctx->state[j] >> 24);
    hash[j * 4 + 1] = (uint8_t)(ctx->state[j] >> 16);
    hash[j * 4 + 2] = (uint8_t)(ctx->state[j] >> 8);
    hash[j * 4 + 3] = (uint8_t)(ctx->state[j]);
  }
}

static int sha256_file_hex(const char *path, char out_hex[65]) {
  int fd = open(path, O_RDONLY);
  if (fd < 0) return -1;
  GpSha256 ctx;
  sha256_init(&ctx);
  uint8_t buf[16384];
  for (;;) {
    ssize_t n = read(fd, buf, sizeof(buf));
    if (n < 0) {
      if (errno == EINTR) continue;
      close(fd);
      return -1;
    }
    if (n == 0) break;
    sha256_update(&ctx, buf, (size_t)n);
  }
  close(fd);
  uint8_t digest[32];
  sha256_final(&ctx, digest);
  static const char HEX[] = "0123456789abcdef";
  for (int i = 0; i < 32; i++) {
    out_hex[i * 2]     = HEX[(digest[i] >> 4) & 0xf];
    out_hex[i * 2 + 1] = HEX[digest[i] & 0xf];
  }
  out_hex[64] = '\0';
  return 0;
}

static int hex_eq_ci(const char *a, const char *b) {
  for (int i = 0; i < 64; i++) {
    if (!a[i] || !b[i]) return 0;
    if (tolower((unsigned char)a[i]) != tolower((unsigned char)b[i])) return 0;
  }
  return a[64] == '\0' && b[64] == '\0';
}

/* ---- Installed game slug collector ---- */

typedef struct {
  char **items;
  size_t count;
  size_t cap;
} SlugSet;

static void slugset_add(SlugSet *set, const char *slug) {
  if (!is_valid_slug(slug)) return;
  for (size_t i = 0; i < set->count; i++) {
    if (strcmp(set->items[i], slug) == 0) return;
  }
  if (set->count == set->cap) {
    size_t ncap = set->cap ? set->cap * 2 : 32;
    char **ni = (char **)realloc(set->items, ncap * sizeof(char *));
    if (!ni) return;
    set->items = ni;
    set->cap = ncap;
  }
  char *dup = strdup(slug);
  if (dup) set->items[set->count++] = dup;
}

static void slugset_free(SlugSet *set) {
  for (size_t i = 0; i < set->count; i++) free(set->items[i]);
  free(set->items);
  set->items = NULL;
  set->count = 0;
  set->cap = 0;
}

static void scan_games_dir(SlugSet *set, const char *games_root) {
  DIR *d = opendir(games_root);
  if (!d) return;
  struct dirent *ent;
  while ((ent = readdir(d)) != NULL) {
    if (ent->d_name[0] == '.') continue;
    if (!is_valid_slug(ent->d_name)) continue;
    char idx[2048];
    if (snprintf(idx, sizeof(idx), "%s/%s/index.html", games_root, ent->d_name) >= (int)sizeof(idx)) continue;
    struct stat st;
    if (stat(idx, &st) == 0 && S_ISREG(st.st_mode)) {
      slugset_add(set, ent->d_name);
    }
  }
  closedir(d);
}

/* ---- Exported C API for Pion extern "C" (and standalone test) ---- */

int32_t gp_pack_init_c(const char *zip_path, const char *prefix, const char *assets_dir, const char *data_dir) {
  free_zip_index();
  free(g_assets_dir); g_assets_dir = NULL;
  free(g_assets_prefix); g_assets_prefix = NULL;
  free(g_data_dir); g_data_dir = NULL;

  if (data_dir && data_dir[0]) {
    g_data_dir = strdup(data_dir);
    mkdir_p_c(g_data_dir);
  }
  if (assets_dir && assets_dir[0]) {
    g_assets_dir = strdup(assets_dir);
  }
  if (prefix && prefix[0]) {
    g_assets_prefix = strdup(prefix);
  }
  if (zip_path && zip_path[0]) {
    if (open_zip_index(zip_path, g_assets_prefix ? g_assets_prefix : "assets") == 0) {
      g_inited = 1;
      return (int32_t)g_entry_count;
    }
    return -1;
  }
  g_inited = 1;
  return 0;
}

int32_t gp_pack_init(const char *zip_path, int64_t zip_len,
                     const char *prefix, int64_t prefix_len,
                     const char *assets_dir, int64_t assets_len,
                     const char *data_dir, int64_t data_len) {
  char *zp = dup_range(zip_path, zip_len);
  char *px = dup_range(prefix, prefix_len);
  char *ad = dup_range(assets_dir, assets_len);
  char *dd = dup_range(data_dir, data_len);
  int32_t rc = gp_pack_init_c(zp, px, ad, dd);
  free(zp); free(px); free(ad); free(dd);
  return rc;
}

static uint8_t *gp_read_raw(const char *rel_raw, size_t *out_len) {
  *out_len = 0;
  char rel[1024];
  if (sanitize_rel(rel_raw, rel, sizeof(rel)) != 0) return NULL;

  /* 1. Data override directory */
  if (g_data_dir) {
    char path[2048];
    if (snprintf(path, sizeof(path), "%s/override/%s", g_data_dir, rel) < (int)sizeof(path)) {
      uint8_t *b = read_file_c(path, out_len);
      if (b) return b;
    }
    /* 2. Dynamically installed packs & refreshed catalog.json */
    if (snprintf(path, sizeof(path), "%s/installed/%s", g_data_dir, rel) < (int)sizeof(path)) {
      uint8_t *b = read_file_c(path, out_len);
      if (b) return b;
    }
  }
  /* 3. Loose assets directory (macOS / dev) */
  if (g_assets_dir) {
    char path[2048];
    if (snprintf(path, sizeof(path), "%s/%s", g_assets_dir, rel) < (int)sizeof(path)) {
      uint8_t *b = read_file_c(path, out_len);
      if (b) return b;
    }
  }
  /* 4. Indexed ZIP/APK archive (Android) */
  const GpZipEntry *e = find_entry(rel);
  if (e) {
    return read_zip_entry(e, out_len);
  }
  return NULL;
}

int32_t gp_pack_exists_c(const char *rel_raw) {
  char rel[1024];
  if (sanitize_rel(rel_raw, rel, sizeof(rel)) != 0) return 0;
  struct stat st;
  if (g_data_dir) {
    char path[2048];
    if (snprintf(path, sizeof(path), "%s/override/%s", g_data_dir, rel) < (int)sizeof(path)) {
      if (stat(path, &st) == 0 && S_ISREG(st.st_mode)) return 1;
    }
    if (snprintf(path, sizeof(path), "%s/installed/%s", g_data_dir, rel) < (int)sizeof(path)) {
      if (stat(path, &st) == 0 && S_ISREG(st.st_mode)) return 1;
    }
  }
  if (g_assets_dir) {
    char path[2048];
    if (snprintf(path, sizeof(path), "%s/%s", g_assets_dir, rel) < (int)sizeof(path)) {
      if (stat(path, &st) == 0 && S_ISREG(st.st_mode)) return 1;
    }
  }
  return find_entry(rel) ? 1 : 0;
}

int32_t gp_pack_exists(const char *rel_ptr, int64_t rel_len) {
  char *r = dup_range(rel_ptr, rel_len);
  int32_t ok = gp_pack_exists_c(r);
  free(r);
  return ok;
}

int32_t gp_pack_extract_prefix_c(const char *prefix, const char *dest_dir) {
  if (!dest_dir || !dest_dir[0]) return -1;
  mkdir_p_c(dest_dir);
  if (!g_entries || g_entry_count == 0) return 0;
  size_t plen = prefix ? strlen(prefix) : 0;
  int32_t count = 0;
  for (size_t i = 0; i < g_entry_count; i++) {
    const GpZipEntry *e = &g_entries[i];
    if (plen > 0 && strncmp(e->name, prefix, plen) != 0) continue;
    const char *base = e->name + plen;
    while (*base == '/') base++;
    if (!base[0]) continue;
    char out_path[2048];
    if (snprintf(out_path, sizeof(out_path), "%s/%s", dest_dir, base) >= (int)sizeof(out_path)) continue;
    struct stat st;
    if (stat(out_path, &st) == 0 && (size_t)st.st_size == (size_t)e->uncomp_size) {
      count++;
      continue;
    }
    size_t len = 0;
    uint8_t *buf = read_zip_entry(e, &len);
    if (buf) {
      if (write_file_atomic_c(out_path, buf, len) == 0) count++;
      free(buf);
    }
  }
  return count;
}

int32_t gp_pack_extract_prefix(const char *pfx, int64_t pfx_len, const char *dest, int64_t dest_len) {
  char *p = dup_range(pfx, pfx_len);
  char *d = dup_range(dest, dest_len);
  int32_t n = gp_pack_extract_prefix_c(p, d);
  free(p); free(d);
  return n;
}

int32_t gp_install_game_zip_c(const char *zip_path, const char *slug, const char *expected_sha) {
  if (!g_data_dir || !g_data_dir[0] || !zip_path || !zip_path[0] || !is_valid_slug(slug)) {
    return -1;
  }
  /* Verify SHA-256 when provided (64 hex chars) */
  if (expected_sha && strlen(expected_sha) == 64) {
    char actual[65];
    if (sha256_file_hex(zip_path, actual) != 0 || !hex_eq_ci(actual, expected_sha)) {
      unlink(zip_path);
      return -2;
    }
  }
  int zfd = -1;
  GpZipEntry *entries = NULL;
  size_t count = 0;
  if (parse_zip_fd(zip_path, NULL, &zfd, &entries, &count) != 0 || count == 0) {
    free_zip_table(entries, count);
    if (zfd >= 0) close(zfd);
    unlink(zip_path);
    return -3;
  }

  char games_dir[1536];
  char staging[1792];
  char target[1792];
  if (snprintf(games_dir, sizeof(games_dir), "%s/installed/games", g_data_dir) >= (int)sizeof(games_dir) ||
      snprintf(staging, sizeof(staging), "%s/%s.staging", games_dir, slug) >= (int)sizeof(staging) ||
      snprintf(target, sizeof(target), "%s/%s", games_dir, slug) >= (int)sizeof(target)) {
    free_zip_table(entries, count);
    close(zfd);
    unlink(zip_path);
    return -4;
  }
  rm_rf_c(staging);
  if (mkdir_p_c(staging) != 0) {
    free_zip_table(entries, count);
    close(zfd);
    unlink(zip_path);
    return -5;
  }

  int32_t extracted = 0;
  int bad = 0;
  for (size_t i = 0; i < count; i++) {
    const GpZipEntry *e = &entries[i];
    if (!is_safe_zip_rel(e->name)) {
      bad = 1;
      break;
    }
    char out_path[2048];
    if (snprintf(out_path, sizeof(out_path), "%s/%s", staging, e->name) >= (int)sizeof(out_path)) {
      bad = 1;
      break;
    }
    size_t ulen = 0;
    uint8_t *buf = read_zip_entry_fd(zfd, e, &ulen);
    if (!buf) {
      bad = 1;
      break;
    }
    int wrc = write_file_direct_c(out_path, buf, ulen);
    free(buf);
    if (wrc != 0) {
      bad = 1;
      break;
    }
    extracted++;
  }
  free_zip_table(entries, count);
  close(zfd);

  char idx_path[2048];
  struct stat st;
  int has_index = (snprintf(idx_path, sizeof(idx_path), "%s/index.html", staging) < (int)sizeof(idx_path) &&
                   stat(idx_path, &st) == 0 && S_ISREG(st.st_mode));
  if (bad || extracted < 1 || !has_index) {
    rm_rf_c(staging);
    unlink(zip_path);
    return -3;
  }
  if (rm_rf_c(target) != 0 || rename(staging, target) != 0) {
    rm_rf_c(staging);
    unlink(zip_path);
    return -6;
  }
  unlink(zip_path);
  return extracted;
}

int32_t gp_install_game_zip(const char *zip_ptr, int64_t zip_len,
                            const char *slug_ptr, int64_t slug_len,
                            const char *sha_ptr, int64_t sha_len) {
  char *zp = dup_range(zip_ptr, zip_len);
  char *sl = dup_range(slug_ptr, slug_len);
  char *sh = dup_range(sha_ptr, sha_len);
  int32_t rc = gp_install_game_zip_c(zp, sl, sh);
  free(zp); free(sl); free(sh);
  return rc;
}

static int is_allowed_adapter_entry(const char *name) {
  if (!is_safe_zip_rel(name)) return 0;
  if (strcmp(name, "__gp_shim.js") == 0) return 1;
  if (strcmp(name, "adapters/version.json") == 0) return 1;
  if (strncmp(name, "adapters/", 9) != 0) return 0;
  const char *f = name + 9;
  size_t fl = strlen(f);
  if (fl <= 4 || strcmp(f + fl - 4, ".css") != 0) return 0;
  for (size_t i = 0; i < fl - 4; i++) {
    unsigned char c = (unsigned char)f[i];
    if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '_')) {
      return 0;
    }
  }
  return 1;
}

static uint8_t *gp_read_builtin_c(const char *rel_raw, size_t *out_len) {
  *out_len = 0;
  char rel[1024];
  if (sanitize_rel(rel_raw, rel, sizeof(rel)) != 0) return NULL;
  if (g_assets_dir) {
    char path[2048];
    if (snprintf(path, sizeof(path), "%s/%s", g_assets_dir, rel) < (int)sizeof(path)) {
      uint8_t *b = read_file_c(path, out_len);
      if (b) return b;
    }
  }
  const GpZipEntry *e = find_entry(rel);
  if (e) {
    return read_zip_entry(e, out_len);
  }
  return NULL;
}

int32_t gp_install_adapters_zip_c(const char *zip_path, const char *expected_sha) {
  if (!g_data_dir || !g_data_dir[0] || !zip_path || !zip_path[0]) {
    return -1;
  }
  if (!expected_sha || strlen(expected_sha) != 64) {
    unlink(zip_path);
    return -2;
  }
  char actual[65];
  if (sha256_file_hex(zip_path, actual) != 0 || !hex_eq_ci(actual, expected_sha)) {
    unlink(zip_path);
    return -2;
  }
  int zfd = -1;
  GpZipEntry *entries = NULL;
  size_t count = 0;
  if (parse_zip_fd(zip_path, NULL, &zfd, &entries, &count) != 0 || count == 0) {
    free_zip_table(entries, count);
    if (zfd >= 0) close(zfd);
    unlink(zip_path);
    return -3;
  }

  char staging[1792];
  char target[1792];
  char old_bak[1792];
  if (snprintf(staging, sizeof(staging), "%s/override.staging", g_data_dir) >= (int)sizeof(staging) ||
      snprintf(target, sizeof(target), "%s/override", g_data_dir) >= (int)sizeof(target) ||
      snprintf(old_bak, sizeof(old_bak), "%s/override.old", g_data_dir) >= (int)sizeof(old_bak)) {
    free_zip_table(entries, count);
    close(zfd);
    unlink(zip_path);
    return -4;
  }
  rm_rf_c(staging);
  if (mkdir_p_c(staging) != 0) {
    free_zip_table(entries, count);
    close(zfd);
    unlink(zip_path);
    return -5;
  }

  int32_t extracted = 0;
  int bad = 0;
  for (size_t i = 0; i < count; i++) {
    const GpZipEntry *e = &entries[i];
    if (!is_allowed_adapter_entry(e->name)) {
      bad = 1;
      break;
    }
    char out_path[2048];
    if (snprintf(out_path, sizeof(out_path), "%s/%s", staging, e->name) >= (int)sizeof(out_path)) {
      bad = 1;
      break;
    }
    size_t ulen = 0;
    uint8_t *buf = read_zip_entry_fd(zfd, e, &ulen);
    if (!buf) {
      bad = 1;
      break;
    }
    int wrc = write_file_direct_c(out_path, buf, ulen);
    free(buf);
    if (wrc != 0) {
      bad = 1;
      break;
    }
    extracted++;
  }
  free_zip_table(entries, count);
  close(zfd);

  char shim_p[2048], base_p[2048];
  struct stat st1, st2;
  int ok_req = (snprintf(shim_p, sizeof(shim_p), "%s/__gp_shim.js", staging) < (int)sizeof(shim_p) &&
                snprintf(base_p, sizeof(base_p), "%s/adapters/_base.css", staging) < (int)sizeof(base_p) &&
                stat(shim_p, &st1) == 0 && S_ISREG(st1.st_mode) &&
                stat(base_p, &st2) == 0 && S_ISREG(st2.st_mode));
  if (bad || extracted < 2 || !ok_req) {
    rm_rf_c(staging);
    unlink(zip_path);
    return -3;
  }
  rm_rf_c(old_bak);
  struct stat tst;
  int had_old = (stat(target, &tst) == 0);
  if (had_old && rename(target, old_bak) != 0) {
    rm_rf_c(staging);
    unlink(zip_path);
    return -6;
  }
  if (rename(staging, target) != 0) {
    if (had_old) rename(old_bak, target);
    rm_rf_c(staging);
    unlink(zip_path);
    return -6;
  }
  if (had_old) rm_rf_c(old_bak);
  unlink(zip_path);
  return extracted;
}

int32_t gp_install_adapters_zip(const char *zip_ptr, int64_t zip_len,
                                const char *sha_ptr, int64_t sha_len) {
  char *zp = dup_range(zip_ptr, zip_len);
  char *sh = dup_range(sha_ptr, sha_len);
  int32_t rc = gp_install_adapters_zip_c(zp, sh);
  free(zp); free(sh);
  return rc;
}

int32_t gp_clear_override_c(void) {
  if (!g_data_dir || !g_data_dir[0]) return 0;
  char target[1792];
  if (snprintf(target, sizeof(target), "%s/override", g_data_dir) >= (int)sizeof(target)) {
    return -1;
  }
  return rm_rf_c(target);
}

int32_t gp_clear_override(void) {
  return gp_clear_override_c();
}

void *gp_read_builtin_raw(const char *rel_ptr, int64_t rel_len, int64_t *out_len) {
  char *r = dup_range(rel_ptr, rel_len);
  size_t len = 0;
  uint8_t *buf = gp_read_builtin_c(r, &len);
  free(r);
  if (out_len) *out_len = (int64_t)len;
  return (void *)buf;
}

int32_t gp_remove_game_c(const char *slug) {
  if (!g_data_dir || !g_data_dir[0] || !is_valid_slug(slug)) return -1;
  char target[2048];
  if (snprintf(target, sizeof(target), "%s/installed/games/%s", g_data_dir, slug) >= (int)sizeof(target)) {
    return -1;
  }
  return rm_rf_c(target);
}

int32_t gp_remove_game(const char *slug_ptr, int64_t slug_len) {
  char *sl = dup_range(slug_ptr, slug_len);
  int32_t rc = gp_remove_game_c(sl);
  free(sl);
  return rc;
}

void *gp_list_installed_raw(int64_t *out_len) {
  SlugSet set = { NULL, 0, 0 };
  if (g_data_dir && g_data_dir[0]) {
    char d[2048];
    if (snprintf(d, sizeof(d), "%s/installed/games", g_data_dir) < (int)sizeof(d)) {
      scan_games_dir(&set, d);
    }
  }
  if (g_assets_dir && g_assets_dir[0]) {
    char d[2048];
    if (snprintf(d, sizeof(d), "%s/games", g_assets_dir) < (int)sizeof(d)) {
      scan_games_dir(&set, d);
    }
  }
  if (g_entries && g_entry_count > 0) {
    for (size_t i = 0; i < g_entry_count; i++) {
      const char *nm = g_entries[i].name;
      if (strncmp(nm, "games/", 6) != 0) continue;
      const char *rest = nm + 6;
      const char *slash = strchr(rest, '/');
      if (!slash || strcmp(slash + 1, "index.html") != 0) continue;
      size_t slen = (size_t)(slash - rest);
      if (slen > 0 && slen <= 64) {
        char slug[68];
        memcpy(slug, rest, slen);
        slug[slen] = '\0';
        slugset_add(&set, slug);
      }
    }
  }
  size_t total = 0;
  for (size_t i = 0; i < set.count; i++) total += strlen(set.items[i]) + 1;
  char *out = (char *)malloc(total > 0 ? total + 1 : 1);
  if (!out) {
    slugset_free(&set);
    if (out_len) *out_len = 0;
    return NULL;
  }
  size_t pos = 0;
  for (size_t i = 0; i < set.count; i++) {
    size_t l = strlen(set.items[i]);
    if (pos > 0) out[pos++] = '\n';
    memcpy(out + pos, set.items[i], l);
    pos += l;
  }
  out[pos] = '\0';
  slugset_free(&set);
  if (out_len) *out_len = (int64_t)pos;
  return (void *)out;
}

int32_t gp_write_file_c(const char *path, const uint8_t *data, size_t len) {
  return write_file_atomic_c(path, data, len);
}

void *gp_pack_read_raw(const char *rel_ptr, int64_t rel_len, int64_t *out_len) {
  char *r = dup_range(rel_ptr, rel_len);
  size_t len = 0;
  uint8_t *buf = gp_read_raw(r, &len);
  free(r);
  if (out_len) *out_len = (int64_t)len;
  return (void *)buf;
}

void *gp_read_file_raw(const char *path_ptr, int64_t path_len, int64_t *out_len) {
  char *p = dup_range(path_ptr, path_len);
  size_t len = 0;
  uint8_t *buf = read_file_c(p, &len);
  free(p);
  if (out_len) *out_len = (int64_t)len;
  return (void *)buf;
}

void gp_raw_free(void *p) {
  if (p) free(p);
}

int32_t gp_write_file(const char *path_ptr, int64_t path_len, const uint8_t *data, int64_t data_len) {
  char *p = dup_range(path_ptr, path_len);
  int32_t rc = write_file_atomic_c(p, data ? data : (const uint8_t *)"", data_len > 0 ? (size_t)data_len : 0);
  free(p);
  return rc;
}

int32_t gp_unlink_file(const char *path_ptr, int64_t path_len) {
  char *p = dup_range(path_ptr, path_len);
  int32_t rc = unlink(p);
  free(p);
  return rc;
}

int32_t gp_mkdir_p(const char *path_ptr, int64_t path_len) {
  char *p = dup_range(path_ptr, path_len);
  int32_t rc = mkdir_p_c(p);
  free(p);
  return rc;
}

void *gp_abspath_raw(const char *path_ptr, int64_t path_len, int64_t *out_len) {
  char *p = dup_range(path_ptr, path_len);
  if (!p) {
    if (out_len) *out_len = 0;
    return NULL;
  }
  char resolved[PATH_MAX];
  const char *src = realpath(p, resolved) ? resolved : p;
  size_t len = strlen(src);
  char *out = dup_range(src, (int64_t)len);
  free(p);
  if (out_len) *out_len = out ? (int64_t)len : 0;
  return (void *)out;
}
