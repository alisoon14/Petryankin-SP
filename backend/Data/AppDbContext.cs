using Microsoft.EntityFrameworkCore;

namespace Petryankin.Api.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<AuthSession> AuthSessions => Set<AuthSession>();
    public DbSet<Project> Projects => Set<Project>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>(entity =>
        {
            entity.ToTable("users");
            entity.HasKey(user => user.Id);
            entity.Property(user => user.Id).HasColumnName("id");
            entity.Property(user => user.Email).HasColumnName("email").HasMaxLength(320).IsRequired();
            entity.HasIndex(user => user.Email).IsUnique();
            entity.Property(user => user.PasswordHash).HasColumnName("password_hash").HasMaxLength(255).IsRequired();
            entity.Property(user => user.CreatedAt).HasColumnName("created_at").IsRequired();
        });

        modelBuilder.Entity<AuthSession>(entity =>
        {
            entity.ToTable("auth_sessions");
            entity.HasKey(session => session.TokenHash);
            entity.Property(session => session.TokenHash).HasColumnName("token_hash").HasMaxLength(64);
            entity.Property(session => session.UserId).HasColumnName("user_id");
            entity.Property(session => session.ExpiresAt).HasColumnName("expires_at").IsRequired();
            entity.HasOne<User>().WithMany().HasForeignKey(session => session.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Project>(entity =>
        {
            entity.ToTable("projects");
            entity.HasKey(project => project.Id);
            entity.Property(project => project.Id).HasColumnName("id");
            entity.Property(project => project.Name).HasColumnName("name").HasMaxLength(200).IsRequired();
            entity.Property(project => project.Location).HasColumnName("location").HasMaxLength(255).IsRequired();
            entity.Property(project => project.Status).HasColumnName("status").HasMaxLength(50).IsRequired();
            entity.Property(project => project.Description).HasColumnName("description").HasMaxLength(2000);
            entity.Property(project => project.CreatedAt).HasColumnName("created_at");
            entity.Property(project => project.OwnerId).HasColumnName("owner_id");
            entity.Property(project => project.SceneJson).HasColumnName("scene_json").IsRequired();
            entity.HasIndex(project => project.OwnerId);
        });
    }
}

public sealed class User
{
    public int Id { get; set; }
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}

public sealed class AuthSession
{
    public string TokenHash { get; set; } = "";
    public int UserId { get; set; }
    public DateTime ExpiresAt { get; set; }
}

public sealed class Project
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Location { get; set; } = "";
    public string Status { get; set; } = "Планирование";
    public string? Description { get; set; }
    public DateTime CreatedAt { get; set; }
    public int? OwnerId { get; set; }
    public string SceneJson { get; set; } = "{}";
}
