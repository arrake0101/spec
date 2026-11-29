class Spec < Formula
  desc "SQLite product specification graph and 5-view workbench for AI coding agents"
  homepage "https://github.com/arrake0101/spec"
  version "1.2.3"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/arrake0101/spec/releases/download/v#{version}/spec_#{version}_darwin_arm64.tar.gz"
      sha256 "0000000000000000000000000000000000000000000000000000000000000000"
    end
    on_intel do
      url "https://github.com/arrake0101/spec/releases/download/v#{version}/spec_#{version}_darwin_x64.tar.gz"
      sha256 "0000000000000000000000000000000000000000000000000000000000000000"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/arrake0101/spec/releases/download/v#{version}/spec_#{version}_linux_arm64.tar.gz"
      sha256 "0000000000000000000000000000000000000000000000000000000000000000"
    end
    on_intel do
      url "https://github.com/arrake0101/spec/releases/download/v#{version}/spec_#{version}_linux_x64.tar.gz"
      sha256 "0000000000000000000000000000000000000000000000000000000000000000"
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
