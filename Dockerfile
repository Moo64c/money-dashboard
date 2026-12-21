# syntax=docker/dockerfile:1
# Everything the page needs is fetched once, here, and checked against a fixed checksum.
# The running container goes online only for live prices, and only once you switch them on (nginx.conf).
# The npm packages come from the npm registry itself, as published: a CDN copy can differ
# (unpkg once served a different file to GitHub's build machines). Both the archives and the files
# taken out of them are checked.
FROM scratch AS npm
ADD --checksum=sha256:5414fb47b11ae2a8c10a3aac68f833e6fb6e9bde03e9e612ad7da3ea9e9d2663 https://registry.npmjs.org/@huggingface/transformers/-/transformers-4.3.2.tgz /transformers.tgz
ADD --checksum=sha256:0de27582f3e3189dec4a2082513a0af1ea79ae7fd3039bbfe634a526e173cbe0 https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.0-dev.20260914-8d85527a0.tgz /ort.tgz
# Reads investment reports (Apache-2.0). The "legacy" build also runs in browsers that are not the newest.
ADD --checksum=sha256:7461aefcd27c4ef0dd76f9ca5760f09466eb6b3f934432670c12132e7b3d6faa https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz /pdfjs.tgz
FROM nginx:alpine AS unpack
COPY --from=npm / /npm/
RUN mkdir /out && cd /out \
 && tar -xzf /npm/transformers.tgz --strip-components=2 package/dist/transformers.min.js \
 && tar -xzf /npm/ort.tgz --strip-components=2 package/dist/ort-wasm-simd-threaded.asyncify.wasm package/dist/ort-wasm-simd-threaded.asyncify.mjs \
 && mkdir pdfjs && tar -xzf /npm/pdfjs.tgz -C pdfjs --strip-components=3 package/legacy/build/pdf.min.mjs package/legacy/build/pdf.worker.min.mjs \
 && printf '%s  %s\n' \
      8b5a3171f8876bab2b1820a7d65eb87628e3d30bb5ea85b9dd398e76eb34decb transformers.min.js \
      49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082 ort-wasm-simd-threaded.asyncify.wasm \
      0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611 ort-wasm-simd-threaded.asyncify.mjs \
      522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42 pdfjs/pdf.min.mjs \
      b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31 pdfjs/pdf.worker.min.mjs \
    | sha256sum -c - \
 && chmod 755 pdfjs && chmod 644 *.* pdfjs/*

FROM scratch AS vendor
COPY --from=unpack /out/ /
# Multilingual sentence model (Apache-2.0), 50+ languages including Hebrew.
ADD --chmod=755 --checksum=sha256:05b570bff786faa5c4604152aa16f19f77ed6dfc31e47dd0f3dd987078693ac7 https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/2c4055b12046f11709e9df2c122e59ffbdc2f900/config.json /minilm-2c4055b/
ADD --chmod=755 --checksum=sha256:3f5961b9ac86288cccdb97f32fb848d6187c78e1603958c53f3ea1f296b7d8a2 https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/2c4055b12046f11709e9df2c122e59ffbdc2f900/tokenizer_config.json /minilm-2c4055b/
ADD --chmod=755 --checksum=sha256:b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441 https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/2c4055b12046f11709e9df2c122e59ffbdc2f900/tokenizer.json /minilm-2c4055b/
ADD --chmod=755 --checksum=sha256:66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/2c4055b12046f11709e9df2c122e59ffbdc2f900/onnx/model_quantized.onnx /minilm-2c4055b/onnx/

# The same page for GitHub Pages (docker build --target pages --output site .): no container, so category choices
# stay in the browser, and the security policy goes in the page because Pages sends none.
# Pages lets browsers keep every file for 10 minutes, so scripts and styles get an address made from their contents:
# a new version is never mixed with old files, and a refresh is enough to get it.
FROM nginx:alpine AS page
COPY public /site
COPY --from=vendor / /site/vendor/
RUN sed -i -e 's|<meta name="keeps" content="container">|<meta name="keeps" content="browser">|' \
      -e "s|<meta charset=\"utf-8\">|<meta charset=\"utf-8\">\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; worker-src 'self'; form-action 'none'; base-uri 'none'\">|" /site/index.html \
 && grep -q 'content="browser"' /site/index.html && grep -q "connect-src 'none'" /site/index.html \
 && v=$(cd /site && find js styles.css -type f | sort | xargs sha256sum | sha256sum | cut -c1-12) \
 && mv /site/js "/site/js-$v" && mv /site/styles.css "/site/styles-$v.css" \
 && sed -i -e "s|src=\"js/app.js\"|src=\"js-$v/app.js\"|" -e "s|href=\"styles.css\"|href=\"styles-$v.css\"|" /site/index.html \
 && grep -q "src=\"js-$v/app.js\"" /site/index.html && grep -q "href=\"styles-$v.css\"" /site/index.html
FROM scratch AS pages
COPY --from=page /site /

FROM nginx:alpine
COPY --from=vendor / /usr/share/nginx/html/vendor/
COPY nginx.conf /etc/nginx/nginx.conf
COPY market.conf /etc/nginx/market.conf
COPY public /usr/share/nginx/html
# Home of the saved categories. A new volume takes over this owner.
RUN mkdir /data && chown nginx:nginx /data
USER nginx
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
