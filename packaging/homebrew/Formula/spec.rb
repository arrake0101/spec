class Spec < Formula
  desc "SQLite product specification graph and 5-view workbench for AI coding agents"
  homepage "https://github.com/arrake0101/spec"
  version "1.2.3"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/arrake0101/spec/releases/download/v#{version}/spec_#{version}_darwin_arm64.tar.gz"
      sha256 "53696a177e132c249d72537a77b4e0836b88a3a8743fa836bb629c9199272169"
    end
    on_intel do
      url "https://github.com/arrake0101/spec/releases/download/v#{version}/spec_#{version}_darwin_x64.tar.gz"
      sha256 "c87c309f5209849f083c5d1c1ee7a04e256755420e0963e6aea664b26243fbab"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/arrake0101/spec/releases/download/v#{version}/spec_#{version}_linux_arm64.tar.gz"
      sha256 "d5ba834c30be05b8316c34dfab06f04cacd4f13eb18ac6dd2466a2cd13ba36c8"
    end
    on_intel do
      url "https://github.com/arrake0101/spec/releases/download/v#{version}/spec_#{version}_linux_x64.tar.gz"
      sha256 "8cfd4a2f7696e13d487353c170b4248332f1489ce04a80daa93e10b48deb88c3"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"bin/spec"
  end

  def caveats
    <<~EOS
      To sync global skills and the Antigravity native Sidecar plugin, run:
        spec skill install --global all
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/spec --version")
  end
end
