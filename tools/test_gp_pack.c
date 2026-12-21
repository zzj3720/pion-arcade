#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

extern int32_t gp_pack_init_c(const char *zip_path, const char *prefix, const char *assets_dir, const char *data_dir);
extern int32_t gp_pack_exists_c(const char *rel_raw);
extern int32_t gp_install_game_zip_c(const char *zip_path, const char *slug, const char *expected_sha);
extern int32_t gp_remove_game_c(const char *slug);
extern void *gp_pack_read_raw(const char *rel_ptr, int64_t rel_len, int64_t *out_len);
extern void *gp_list_installed_raw(int64_t *out_len);
extern void gp_raw_free(void *p);
extern int32_t gp_write_file_c(const char *path, const uint8_t *data, size_t len);

/* Mode 1: test_gp_pack <apk-or-zip> [check-entry ...]
 * Mode 2: test_gp_pack --selftest <tmp-dir> <good.zip> <good-sha256> <evil.zip>
 */
int main(int argc, char **argv) {
  if (argc >= 6 && strcmp(argv[1], "--selftest") == 0) {
    const char *dir = argv[2];
    const char *good_zip = argv[3];
    const char *good_sha = argv[4];
    const char *evil_zip = argv[5];

    assert(gp_pack_init_c(NULL, "assets", NULL, dir) == 0);

    /* 1. Wrong SHA must fail with -2 */
    const char *bad_sha = "0000000000000000000000000000000000000000000000000000000000000000";
    char good_copy[1024];
    snprintf(good_copy, sizeof(good_copy), "%s/bad_try.zip", dir);
    FILE *fi = fopen(good_zip, "rb");
    FILE *fo = fopen(good_copy, "wb");
    assert(fi && fo);
    char buf[4096];
    size_t nr;
    while ((nr = fread(buf, 1, sizeof(buf), fi)) > 0) fwrite(buf, 1, nr, fo);
    fclose(fi);
    fclose(fo);
    int32_t r_bad = gp_install_game_zip_c(good_copy, "demo", bad_sha);
    printf("bad sha rc=%d (expect -2)\n", r_bad);
    assert(r_bad == -2);

    /* 2. Zip-slip must fail with -3 */
    char evil_copy[1024];
    snprintf(evil_copy, sizeof(evil_copy), "%s/evil_try.zip", dir);
    fi = fopen(evil_zip, "rb");
    fo = fopen(evil_copy, "wb");
    assert(fi && fo);
    while ((nr = fread(buf, 1, sizeof(buf), fi)) > 0) fwrite(buf, 1, nr, fo);
    fclose(fi);
    fclose(fo);
    int32_t r_evil = gp_install_game_zip_c(evil_copy, "evil", "");
    printf("zip-slip rc=%d (expect -3)\n", r_evil);
    assert(r_evil == -3);

    /* 3. Good SHA installs atomically into installed/games/demo */
    snprintf(good_copy, sizeof(good_copy), "%s/good_try.zip", dir);
    fi = fopen(good_zip, "rb");
    fo = fopen(good_copy, "wb");
    assert(fi && fo);
    while ((nr = fread(buf, 1, sizeof(buf), fi)) > 0) fwrite(buf, 1, nr, fo);
    fclose(fi);
    fclose(fo);
    int32_t r_ok = gp_install_game_zip_c(good_copy, "demo", good_sha);
    printf("good install rc=%d (expect >=1)\n", r_ok);
    assert(r_ok >= 1);

    /* 4. List installed includes demo */
    int64_t llen = 0;
    char *list = (char *)gp_list_installed_raw(&llen);
    printf("installed list: [%s]\n", list ? list : "");
    assert(list && strstr(list, "demo") != NULL);
    gp_raw_free(list);

    /* 5. Read back installed index.html */
    const char *rel = "games/demo/index.html";
    assert(gp_pack_exists_c(rel) == 1);
    int64_t rlen = 0;
    char *html = (char *)gp_pack_read_raw(rel, (int64_t)strlen(rel), &rlen);
    assert(html && rlen > 0 && strstr(html, "DEMO") != NULL);
    gp_raw_free(html);

    /* 6. Save persists across uninstall */
    char save_path[1024];
    snprintf(save_path, sizeof(save_path), "%s/saves/demo.json", dir);
    const char *sav = "{\"score\":42}";
    assert(gp_write_file_c(save_path, (const uint8_t *)sav, strlen(sav)) == 0);
    assert(gp_remove_game_c("demo") == 0);
    assert(gp_pack_exists_c(rel) == 0);
    struct stat st;
    assert(stat(save_path, &st) == 0 && st.st_size == (off_t)strlen(sav));
    printf("GP_PACK SELFTEST PASSED\n");
    return 0;
  }

  if (argc < 2) {
    fprintf(stderr, "usage: %s <apk-or-zip> [check-entry ...]\n", argv[0]);
    return 2;
  }
  const char *zip = argv[1];
  int32_t n = gp_pack_init_c(zip, "assets", NULL, "/tmp/gp_pack_test_data");
  printf("indexed %d entries from %s\n", n, zip);
  assert(n > 0);
  int missing = 0;
  for (int i = 2; i < argc; i++) {
    int ok = gp_pack_exists_c(argv[i]);
    if (!ok) {
      fprintf(stderr, "MISSING in archive: %s\n", argv[i]);
      missing++;
    } else {
      printf("OK: %s\n", argv[i]);
    }
  }
  return missing ? 1 : 0;
}
