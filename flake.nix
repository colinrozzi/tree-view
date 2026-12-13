{
  description = "tree-view: the field's tree, as one bundled package (README)";

  inputs = {
    # binaryen, which the bundler's wasm-merge composes the package with
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs = { self, nixpkgs, ... }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
      # the bundler: theater-repl's linux release binary (statically linked), the version WISP
      # names, by its published sha256 (field-view pins the same); CI checks the same pin
      wisp = pkgs.runCommand "theater-repl-v0.1.88" { } ''
        mkdir -p $out/bin
        cp ${pkgs.fetchurl {
          url = "https://github.com/colinrozzi/wisp/releases/download/v0.1.88/theater-repl-linux-x86_64";
          sha256 = "75ccf2b03651cdf140f00e7f88998fd2ddf19b564e4fd641936c6184644e1612";
        }} $out/bin/theater-repl
        chmod +x $out/bin/theater-repl
      '';
      # tree-view.wasm, by package.sh, from the tree's sources only; with the manifest template it
      # was bundled against and its sha256
      tree-view = pkgs.runCommand "tree-view" { nativeBuildInputs = [ pkgs.binaryen ]; } ''
        export HOME=$TMPDIR
        mkdir -p src/package $out
        cp ${./package.sh} src/package.sh
        cp ${./package-start.wisp} src/package-start.wisp
        cp ${./tree.wisp} src/tree.wisp
        cp ${./assets.wisp} src/assets.wisp
        cp -r ${./assets} src/assets
        cp ${./package/tree-view.toml} src/package/tree-view.toml
        THEATER_REPL=${wisp}/bin/theater-repl bash src/package.sh $out
        cp ${./package/tree-view.toml} $out/tree-view.toml
        (cd $out && sha256sum tree-view.wasm > tree-view.wasm.sha256)
      '';
    in
    {
      packages.${system} = {
        inherit tree-view wisp;
        default = tree-view;
      };
      # the tools the tests run with: the pinned bundler and daemon, binaryen, python3, and node for
      # the page's pure modules (tests/model, node --test; no npm packages)
      devShells.${system} = {
        default = pkgs.mkShell {
          packages = [ wisp pkgs.binaryen pkgs.python3 pkgs.nodejs ];
        };
        # the page in real browsers (tests/test-page): Playwright and its browsers from nixpkgs,
        # kept out of the default shell so the other tests don't fetch them
        browser = pkgs.mkShell {
          packages = [ (pkgs.python3.withPackages (p: [ p.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = "${pkgs.playwright-driver.browsers}";
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          # WebKit needs an EGL display: on a machine without GL drivers (GitHub's runners) it gives
          # up ("Could not create EGL display"), so it gets nixpkgs' Mesa, rendering in software
          __EGL_VENDOR_LIBRARY_FILENAMES = "${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json";
          LIBGL_DRIVERS_PATH = "${pkgs.mesa}/lib/dri";
          LIBGL_ALWAYS_SOFTWARE = "1";
        };
      };
    };
}
